import {
  ok,
  type Async,
  type ChangeId,
  type DomainEvent,
  type Result,
  type Span,
  type UnitId,
} from "@livespec/contracts";
import { publishAfterCommit, traced } from "@livespec/contracts/app";
import type { Decided, FollowUp, UnitsDecision, UnitsRefusal } from "../domain/decision.ts";
import type { ChangeInfo } from "../domain/facts.ts";
import type { ReviewFacts } from "../domain/status.ts";
import { detachedRequests } from "../domain/stuck.ts";
import type { Amendment, Receipt, Unit, UnitPlan, UnitsErrorCode } from "../domain/unit.ts";
import { openBaseReport } from "./base-reports.ts";
import { readRepo, unitRepo, type UnitsServiceDeps, type UnitsUnit } from "./deps.ts";
import type { PlanGuard, UnitRepository, UnitRequestOpener } from "./ports.ts";
import { withStuckRequest } from "./with-stuck-request.ts";
import { numberChanges } from "../domain/versions.ts";
import { createUnitMutex, type UnitMutex } from "./unit-mutex.ts";

/** A plain command that lost the plan version is read, gathered and decided once more. */
export const MAX_PLAIN_REDECIDES = 1;
/** An effect command's record is re-decided up to 3 times; its effects never run again. */
export const MAX_RECORD_REDECIDES = 3;

/** Everything stored for one change, read in one pass. */
export type UnitsState = {
  readonly plan: UnitPlan | undefined;
  readonly units: readonly Unit[];
  readonly receipts: readonly Receipt[];
  readonly amendments: readonly Amendment[];
};

/** The change state of an effect command and its unit (undefined when the id is unknown). */
export type EffectState = UnitsState & { readonly unit: Unit | undefined };

/** Foreign facts every effect command's pre-decide reads. */
export type EffectFacts = {
  readonly change: ChangeInfo | undefined;
  readonly budget: number;
  readonly reviews: ReadonlyMap<UnitId, ReviewFacts>;
};

/** A decided write and the value the command answers. */
export type Decision<V> = Result<
  { readonly change: UnitsDecision; readonly value: V },
  UnitsRefusal
>;

/**
 * What a committed command returns: its value, the follow-ups to run, the saved plan and the base
 * report it opened.
 */
export type Committed<V> = {
  readonly value: V;
  readonly followUps: readonly FollowUp[];
  readonly plan?: UnitPlan;
  /** Seq of the report opened with the write. */
  readonly report?: number;
};

export type PlainCommand<F, V> = {
  readonly name: string;
  /** Port facts read outside any unit of work (the store has one connection). */
  gather(state: UnitsState): Promise<Result<F, UnitsRefusal>>;
  /**
   * Decides on the state reloaded inside the unit. It may write through `open` only, and only
   * once every check has passed: a returned refusal still commits.
   */
  decide(
    state: UnitsState,
    facts: F,
    open: UnitRequestOpener,
    guard: PlanGuard,
  ): Decision<V> | Promise<Decision<V>>;
};

export type EffectCommand<P, E, F, V> = {
  readonly name: string;
  /** Refuses before any effect runs. */
  pre(state: EffectState, facts: EffectFacts): Result<P, UnitsRefusal>;
  /** Runs once, outside any unit of work. */
  effects(p: P, signal?: AbortSignal): Promise<E>;
  /**
   * Port facts `record` needs as they are after the effects, read outside any unit of work and
   * again for every attempt to record.
   */
  recordFacts(p: P, e: E): Promise<F>;
  /** Pure decision on the state reloaded inside the unit, with the effect results and facts. */
  record(state: EffectState, p: P, e: E, facts: F): Decision<V>;
};

/** Wraps a domain decision whose value the caller does not need. */
export const decided = <V>(d: Decided, value: (change: UnitsDecision) => V): Decision<V> =>
  d.ok ? ok({ change: d.value, value: value(d.value) }) : d;

export const plainDecision = (d: Decided): Decision<undefined> => decided(d, () => undefined);

async function loadState(repo: UnitRepository, changeId: ChangeId): Promise<UnitsState> {
  const plan = await repo.plan(changeId);
  const units = await repo.units(changeId);
  const receipts = await repo.receipts(changeId);
  const amendments = await repo.amendments(changeId);
  return { plan, units, receipts, amendments };
}

/** The stored state of a change, read on the outer store (never inside a unit). */
export const readState = (deps: UnitsServiceDeps, changeId: ChangeId): Promise<UnitsState> =>
  loadState(readRepo(deps), changeId);

const EMPTY: UnitsState = { plan: undefined, units: [], receipts: [], amendments: [] };

async function loadEffectState(repo: UnitRepository, unitId: UnitId): Promise<EffectState> {
  const found = await repo.unitById(unitId);
  if (found === undefined) return { ...EMPTY, unit: undefined };
  const state = await loadState(repo, found.changeId);
  return { ...state, unit: state.units.find((u) => u.id === unitId) };
}

const versionOf = (plan: UnitPlan | undefined): number => plan?.version ?? 0;

function unitsChanged(deps: WriteDeps, plan: UnitPlan): DomainEvent {
  return {
    id: deps.ids.next("event"),
    type: "units.changed",
    occurredAt: deps.clock.now(),
    projectId: plan.projectId,
    payload: { changeId: plan.changeId, version: plan.version },
  };
}

const writesSomething = (d: Numbered): boolean =>
  d.units.length + d.receipts.length + d.amendments.length + d.events.length > 0;

type WriteDeps = Pick<UnitsServiceDeps, "ids" | "clock">;

/** Saves a decision in the unit: plan first, units before receipts, then events. */
export async function writeDecision(
  deps: WriteDeps,
  repo: UnitRepository,
  uow: UnitsUnit,
  before: UnitPlan | undefined,
  d: Numbered,
): Promise<void> {
  if (d.plan === undefined) {
    if (writesSomething(d)) throw new Error("a units decision wrote without a plan");
    return;
  }
  const expected = versionOf(before);
  if (d.plan.version !== expected + 1) {
    throw new Error(`plan ${d.plan.changeId} must move from version ${expected} by 1`);
  }
  // The unit runs under BEGIN IMMEDIATE after the version check, so this cannot race.
  if (!(await repo.savePlan(d.plan, expected))) {
    throw new Error(`plan ${d.plan.changeId} changed inside its unit`);
  }
  await repo.putUnits(d.units);
  for (const receipt of d.receipts) await repo.appendReceipt(receipt);
  for (const amendment of d.amendments) await repo.putAmendment(amendment);
  for (const event of d.events) uow.recordEvent(event);
  uow.recordEvent(unitsChanged(deps, d.plan));
}

type Attempt<V> =
  | { readonly kind: "stale" }
  | { readonly kind: "done"; readonly result: Result<Committed<V>, UnitsRefusal> };

/** A decision whose unit versions and plan revision are numbered. */
export type Numbered = Omit<UnitsDecision, "plan"> & { readonly plan?: UnitPlan };

/** The decision with its unit versions and plan revision, ready to be saved. */
function numbered(deps: UnitsServiceDeps, before: UnitsState, d: UnitsDecision): Numbered {
  const { plan, ...rest } = d;
  if (plan === undefined) return rest;
  return { ...rest, ...numberChanges(before, { ...rest, plan }, deps.clock.now()) };
}

type Decide<S, V> = (
  state: S,
  open: UnitRequestOpener,
  guard: PlanGuard,
) => Decision<V> | Promise<Decision<V>>;

/** The saved plan, and the base report opened for a write that asks for one. */
async function savedOf(
  repo: UnitRepository,
  { plan, opensReport }: Numbered,
): Promise<{ plan?: UnitPlan; report?: number }> {
  if (plan === undefined) return {};
  if (opensReport !== true) return { plan };
  return { plan, report: await openBaseReport(repo, plan.changeId) };
}

/**
 * Reloads in one unit, decides when the plan version is still `expected`, opens the Stuck
 * request the decision asks for, withdraws those its units no longer hold, and saves.
 */
async function commit<S extends UnitsState, V>(
  deps: UnitsServiceDeps,
  expected: number,
  load: (repo: UnitRepository) => Promise<S>,
  decide: Decide<S, V>,
) {
  return deps.requests.transact(async (uow, open, guard): Promise<Attempt<V>> => {
    const repo = unitRepo(deps, uow);
    const state = await load(repo);
    if (versionOf(state.plan) !== expected) return { kind: "stale" };
    const decision = await decide(state, open, guard);
    if (!decision.ok) return { kind: "done", result: decision };
    const { value } = decision.value;
    const raised = await withStuckRequest(open, state.units, decision.value.change);
    const change = numbered(deps, state, raised);
    for (const { requestId, reason } of detachedRequests(state.units, change.units)) {
      await open.withdrawStuck(requestId, reason);
    }
    await writeDecision(deps, repo, uow, state.plan, change);
    const saved = await savedOf(repo, change);
    return { kind: "done", result: ok({ value, followUps: change.followUps, ...saved }) };
  });
}

/** Commits until the version holds, at most `attempts` times; publishes after commit. */
async function commitWithRetries<S extends UnitsState, V>(
  deps: UnitsServiceDeps,
  attempts: number,
  read: () => Promise<{ expected: number; decide: Decide<S, V> } | Attempt<V>>,
  load: (repo: UnitRepository) => Promise<S>,
  what: string,
): Promise<Result<Committed<V>, UnitsRefusal>> {
  for (let attempt = 0; attempt < attempts; attempt++) {
    const prepared = await read();
    if ("kind" in prepared) {
      if (prepared.kind === "stale") continue;
      return prepared.result;
    }
    const { value, events } = await commit(deps, prepared.expected, load, prepared.decide);
    if (value.kind === "stale") continue;
    await publishAfterCommit(deps.bus, events, deps.logger);
    return value.result;
  }
  throw new Error(`${what} kept changing`);
}

function logged<V>(
  deps: UnitsServiceDeps,
  name: string,
  ids: { changeId?: ChangeId; unitId?: UnitId },
  result: Result<Committed<V>, UnitsRefusal>,
): Result<Committed<V>, UnitsRefusal> {
  if (!result.ok) {
    deps.logger.info("units command refused", { op: name, ...ids, code: result.error.code });
  } else if (result.value.plan !== undefined) {
    deps.logger.debug("units command committed", {
      op: name,
      ...ids,
      version: result.value.plan.version,
    });
  }
  return result;
}

/**
 * Runs a plain command: read and gather port facts outside any unit, then decide and save in
 * one unit; a lost plan version is read, gathered and decided again once.
 */
export function runPlain<F, V>(
  deps: UnitsServiceDeps,
  changeId: ChangeId,
  cmd: PlainCommand<F, V>,
): Async<Committed<V>, UnitsErrorCode> {
  const load = (repo: UnitRepository) => loadState(repo, changeId);
  return traced(deps.tracer, `units.${cmd.name}`, { "change.id": changeId }, async () => {
    const result = await commitWithRetries(
      deps,
      1 + MAX_PLAIN_REDECIDES,
      async () => {
        const state = await load(readRepo(deps));
        const facts = await cmd.gather(state);
        if (!facts.ok) return { kind: "done", result: facts };
        return {
          expected: versionOf(state.plan),
          decide: (s: UnitsState, open: UnitRequestOpener, guard: PlanGuard) =>
            cmd.decide(s, facts.value, open, guard),
        };
      },
      load,
      `units of change ${changeId}`,
    );
    return logged(deps, cmd.name, { changeId }, result);
  });
}

async function effectFacts(deps: UnitsServiceDeps, state: EffectState): Promise<EffectFacts> {
  const changeId = state.unit?.changeId;
  if (changeId === undefined) return { change: undefined, budget: 0, reviews: new Map() };
  const change = await deps.changes.get(changeId);
  const { fixRounds } = await deps.limits.of(changeId);
  const reviews = await deps.reviews.ofChange(changeId);
  return { change, budget: fixRounds, reviews };
}

const mutexes = new WeakMap<UnitsServiceDeps, UnitMutex>();

/** One mutex per service instance (its deps), so separate services never wait on each other. */
function mutexOf(deps: UnitsServiceDeps): UnitMutex {
  const known = mutexes.get(deps);
  if (known) return known;
  const created = createUnitMutex();
  mutexes.set(deps, created);
  return created;
}

async function runEffectLocked<P, E, F, V>(
  deps: UnitsServiceDeps,
  span: Span,
  unitId: UnitId,
  cmd: EffectCommand<P, E, F, V>,
  signal: AbortSignal | undefined,
): Promise<Result<Committed<V>, UnitsRefusal>> {
  const state = await loadEffectState(readRepo(deps), unitId);
  const changeId = state.unit?.changeId;
  if (changeId !== undefined) span.setAttribute("change.id", changeId);
  const pre = cmd.pre(state, await effectFacts(deps, state));
  if (!pre.ok) return pre;
  if (changeId === undefined) throw new Error(`effect command ${cmd.name} passed an unknown unit`);
  const effects = await cmd.effects(pre.value, signal);
  const load = (repo: UnitRepository) => loadEffectState(repo, unitId);
  return commitWithRetries(
    deps,
    1 + MAX_RECORD_REDECIDES,
    async () => {
      const expected = versionOf(await readRepo(deps).plan(changeId));
      const facts = await cmd.recordFacts(pre.value, effects);
      return { expected, decide: (s: EffectState) => cmd.record(s, pre.value, effects, facts) };
    },
    load,
    `units of change ${changeId}`,
  );
}

/**
 * Runs an effect command under the unit's in-process mutex: pre-decide on stored state, run the
 * effects once outside any unit, then record in one unit, re-decided on a lost plan version.
 */
export function runEffect<P, E, F, V>(
  deps: UnitsServiceDeps,
  unitId: UnitId,
  cmd: EffectCommand<P, E, F, V>,
  signal?: AbortSignal,
): Async<Committed<V>, UnitsErrorCode> {
  return traced(deps.tracer, `units.${cmd.name}`, { "unit.id": unitId }, (span) =>
    mutexOf(deps)(unitId, async () =>
      logged(deps, cmd.name, { unitId }, await runEffectLocked(deps, span, unitId, cmd, signal)),
    ),
  );
}
