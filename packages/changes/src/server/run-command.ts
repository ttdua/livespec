import {
  domainError,
  err,
  ok,
  type ChangeId,
  type DomainError,
  type DomainEvent,
  type ProjectId,
  type Result,
  type Span,
} from "@livespec/contracts";
import { publishAfterCommit } from "@livespec/contracts/app";
import type { NewEffect } from "@livespec/store";
import type { Actor, Change, ChangeDocument, ChangeErrorCode } from "../domain/change.ts";
import type { Decision, Facts, NewStep } from "../domain/decision.ts";
import { factsOf, readRepo, unitRepo, type ChangeUnit, type ChangesServiceDeps } from "./deps.ts";
import type { BoundPorts, ChangeRepository } from "./ports.ts";

export type ChangeError = DomainError<ChangeErrorCode>;
export type ChangeResult<V> = Result<V, ChangeError>;

/** What a decision writes and what the command answers; a refusal may still write steps. */
export type Effect<V> = Readonly<{
  /** The next stored version of the change; saved when its version moved. */
  next?: Change;
  /** The change's document, to be stored; it leaves the version of the change. */
  document?: ChangeDocument;
  /** Outbox effects, stored with the writes; a key that is stored already is left as it is. */
  effects?: readonly NewEffect[];
  steps: readonly NewStep[];
  events: readonly DomainEvent[];
  result: ChangeResult<V>;
}>;

export type UnitContext = BoundPorts & Readonly<{ repo: ChangeRepository; f: Facts }>;

export type Command<F, V> = Readonly<{
  actor: Actor;
  /** Facts read through ports and the outer store; runs outside any unit. */
  gather(change: Change): Promise<ChangeResult<F>>;
  /**
   * Runs inside the unit on the reloaded change; reads through `ctx.repo`, `ctx.gates`,
   * `ctx.deltas` and `ctx.plans` only. `ctx.stuck`, `ctx.closing` and `ctx.gates.withdrawOpen`
   * write in the unit, which commits even when the effect is a refusal.
   */
  decide(change: Change, facts: F, ctx: UnitContext): Effect<V> | Promise<Effect<V>>;
}>;

export type Ran<V> = Readonly<{ result: ChangeResult<V>; before?: Change }>;

/** Restarts after the first attempt when the change moved between the read and the unit. */
const MAX_RESTARTS = 3;

export const notFound = (id: ChangeId): Result<never, DomainError<"change-not-found">> =>
  err(domainError("change-not-found", `change ${id} not found`, { changeId: id }));

export const refused = <V>(error: ChangeError): Effect<V> => ({
  steps: [],
  events: [],
  result: err(error),
});

/** The refusal of closing or returning a change whose merge is being completed. */
export const mergeInProgress = (): Effect<never> =>
  refused(domainError("merge-in-progress", "the merge of the change is being completed"));

export function fromDecision(decision: Decision): Effect<Change> {
  if (!decision.ok) return refused(decision.error);
  const { change, steps, events } = decision.value;
  return { next: change, steps, events, result: ok(change) };
}

const bumped = new WeakMap<ChangeUnit, Set<string>>();

/** Bumps the board once per unit and project; the project is marked only after the bump. */
async function bumpBoardOnce(repo: ChangeRepository, uow: ChangeUnit, projectId: ProjectId) {
  const seen = bumped.get(uow) ?? new Set<string>();
  bumped.set(uow, seen);
  if (seen.has(projectId)) return;
  await repo.bumpBoard(projectId);
  seen.add(projectId);
}

/** Appends `steps` after the change's last row, bumps the board and records `events`. */
export async function recordSteps(
  repo: ChangeRepository,
  uow: ChangeUnit,
  change: Change,
  effect: Pick<Effect<unknown>, "steps" | "events">,
): Promise<void> {
  if (effect.steps.length > 0) {
    const last = (await repo.timeline(change.id)).at(-1)?.seq ?? 0;
    await repo.appendSteps(effect.steps.map((step, i) => ({ ...step, seq: last + 1 + i })));
    await bumpBoardOnce(repo, uow, change.projectId);
  }
  for (const event of effect.events) uow.recordEvent(event);
}

async function writeEffect(
  repo: ChangeRepository,
  uow: ChangeUnit,
  before: Change,
  effect: Effect<unknown>,
): Promise<void> {
  const next = effect.next;
  if (next !== undefined && next.version !== before.version) {
    // The unit runs under BEGIN IMMEDIATE after the version check, so this cannot race.
    if (!(await repo.save(next, before.version))) {
      throw new Error(`change ${before.id} changed inside its unit`);
    }
  }
  if (effect.document !== undefined) await repo.saveDocument(effect.document);
  await recordSteps(repo, uow, before, effect);
  for (const stored of effect.effects ?? []) await uow.enqueueEffect(stored);
}

type Attempt<V> =
  Readonly<{ kind: "stale" }> | Readonly<{ kind: "done"; before: Change; result: ChangeResult<V> }>;

async function attemptUnit<F, V>(
  deps: ChangesServiceDeps,
  read: Change,
  facts: F,
  command: Command<F, V>,
) {
  return deps.units.transact(async (uow, bound): Promise<Attempt<V>> => {
    const repo = unitRepo(deps, uow);
    const before = await repo.get(read.id);
    if (before === undefined || before.version !== read.version) return { kind: "stale" };
    const f = factsOf(deps, command.actor);
    const effect = await command.decide(before, facts, { repo, f, ...bound });
    await writeEffect(repo, uow, before, effect);
    return { kind: "done", before, result: effect.result };
  });
}

/**
 * Runs one command: read outside any unit, gather port facts outside any unit (the adapters
 * share the store's single connection), then decide and write in one unit that restarts from
 * the read when the change's version moved; events are published after commit.
 */
export async function runCommand<F, V>(
  deps: ChangesServiceDeps,
  span: Span,
  id: ChangeId,
  command: Command<F, V>,
): Promise<Ran<V>> {
  for (let attempt = 0; attempt <= MAX_RESTARTS; attempt++) {
    const read = await readRepo(deps).get(id);
    if (read === undefined) return { result: notFound(id) };
    span.setAttribute("project.id", read.projectId);
    const facts = await command.gather(read);
    if (!facts.ok) return { result: facts, before: read };
    const { value, events } = await attemptUnit(deps, read, facts.value, command);
    if (value.kind === "stale") continue;
    await publishAfterCommit(deps.bus, events, deps.logger);
    return { result: value.result, before: value.before };
  }
  throw new Error(`change ${id} kept changing`);
}

export const noFacts = async (): Promise<ChangeResult<undefined>> => ok(undefined);
