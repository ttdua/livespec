import { domainError, err, ok, type Async, type ChangeId, type UnitId } from "@livespec/contracts";
import { traced } from "@livespec/contracts/app";
import type { Attempt } from "../domain/attempt.ts";
import { NEW_COUNTERS, type Build, type DispatchUnitCode } from "../domain/build.ts";
import type { LoopChange, LoopUnit } from "../domain/facts.ts";
import { inputKeys } from "../domain/input-keys.ts";
import { isAgentText, parseReport } from "../domain/report.ts";
import { latestSession, unitOf } from "./build-facts.ts";
import { activeState, inUnit, readRepo } from "./build-store.ts";
import { withData } from "./data-text.ts";
import type { LoopRuntime } from "./deps.ts";
import { messageEffect } from "./effects.ts";
import { questionMessage } from "./message-text.ts";
import type { FixLoopRepository } from "./ports.ts";

export type Dispatched = { readonly unitId: UnitId; readonly round: number };
type Reported = { readonly round: number; readonly unitId: UnitId };

type BuildingCode = "build-not-found" | "round-not-open";

const refuse = <C extends string>(code: C, details?: Record<string, unknown>) =>
  err(domainError(code, `the fix loop refused: ${code}`, details));

function changeRefusal(change: LoopChange | undefined): DispatchUnitCode | undefined {
  if (change?.stage !== "started") return "change-not-active";
  if (change.paused) return "change-paused";
  return change.phase?.kind === "build" ? undefined : "wrong-phase";
}

function unitRefusal(unit: LoopUnit, build: Build | undefined): DispatchUnitCode | undefined {
  if (unit.dropped) return "unit-dropped";
  if (unit.buildMode === "inline") return "inline-unit";
  if (build !== undefined && activeState(build) !== undefined) return "build-active";
  if (unit.status === "done") return "unit-done";
  if (unit.status === "stuck") return "unit-stuck";
  return unit.depsDone ? undefined : "unit-blocked";
}

/**
 * What the new build still owes the earlier sessions: a pending close, and the close of those
 * made for another contract. A pending rest is dropped.
 */
async function owedRelease(
  repo: FixLoopRepository,
  unit: LoopUnit,
  current: Build | undefined,
): Promise<Build["release"]> {
  if (current === undefined) return undefined;
  if (current.digest === unit.digest) {
    return current.release?.how === "close" ? current.release : undefined;
  }
  const last = (await repo.attemptsOfUnit(unit.id)).at(-1);
  return last && { taskId: last.taskId, how: "close" };
}

type Dispatch = {
  /** Taken before the change was read, so that a later interrupt is newer. */
  readonly at: Date;
  readonly change: LoopChange;
  readonly unit: LoopUnit;
};

function dispatched(
  { at, change, unit }: Dispatch,
  current: Build | undefined,
  release: Build["release"],
): Build {
  return {
    unitId: unit.id,
    changeId: change.id,
    projectId: change.projectId,
    run: (current?.run ?? 0) + 1,
    budgetFrom: unit.budgetFrom,
    digest: unit.digest,
    dispatchedAt: at,
    state: { kind: "starting", round: unit.roundsUsed + 1, counters: NEW_COUNTERS },
    ...(release ? { release } : {}),
    settled: false,
  };
}

async function dispatch(
  rt: LoopRuntime,
  changeId: ChangeId,
  unitId: UnitId,
): Async<Dispatched, DispatchUnitCode> {
  const at = rt.clock.now();
  const change = await rt.changes.get(changeId);
  const refused = changeRefusal(change);
  if (change === undefined || refused !== undefined) return refuse(refused ?? "change-not-active");
  const unit = (await rt.units.ofChange(changeId)).find((u) => u.id === unitId);
  if (unit === undefined) return refuse("unit-not-found");
  const code = unitRefusal(unit, await readRepo(rt).build(unitId));
  if (code === "unit-stuck") await rt.units.start(unitId, { signal: rt.signal });
  if (code !== undefined) return refuse(code);
  return inUnit(rt, async (repo) => {
    const current = await repo.build(unitId);
    if (current !== undefined && activeState(current) !== undefined) return refuse("build-active");
    const release = await owedRelease(repo, unit, current);
    const build = dispatched({ at, change, unit }, current, release);
    await repo.putBuild(build);
    return ok({ unitId, round: build.state.round });
  });
}

export function dispatchUnit(
  rt: LoopRuntime,
  changeId: ChangeId,
  unitId: UnitId,
): Async<Dispatched, DispatchUnitCode> {
  const attributes = { "change.id": changeId, "unit.id": unitId };
  return traced(rt.tracer, "fix_loop.dispatch_unit", attributes, () =>
    dispatch(rt, changeId, unitId),
  );
}

/** A build that is building and not stopped, in `taskId` when one is given. */
function building(build: Build | undefined, taskId?: string) {
  if (build === undefined) return undefined;
  const state = activeState(build);
  if (state?.kind !== "building" || state.stop !== undefined) return undefined;
  if (taskId !== undefined && state.taskId !== taskId) return undefined;
  return { build, state };
}

async function inBuildSpan<T, C extends string>(
  rt: LoopRuntime,
  name: string,
  build: Build | undefined,
  run: (build: Build) => Async<T, C>,
): Async<T, C | "build-not-found"> {
  const attributes = build ? { "change.id": build.changeId, "unit.id": build.unitId } : {};
  return traced<T, C | "build-not-found">(rt.tracer, `fix_loop.${name}`, attributes, async () =>
    build === undefined ? refuse("build-not-found") : run(build),
  );
}

async function storeReport(
  rt: LoopRuntime,
  found: Build,
  taskId: string,
  raw: unknown,
): Async<Reported, "round-not-open" | "invalid-report" | "dirty-worktree"> {
  if (building(found, taskId) === undefined) return refuse("round-not-open");
  const report = parseReport(raw);
  if (!report.ok) return refuse("invalid-report", { paths: report.error.paths });
  const unit = await unitOf(rt, found);
  if (unit === undefined) return refuse("round-not-open");
  const worktree = await rt.units.worktree(found.changeId, unit.name);
  if (!worktree.ok) throw new Error(`worktree unavailable: ${worktree.error.code}`);
  if (!worktree.value.clean) return refuse("dirty-worktree");
  return inUnit(rt, async (repo) => {
    const current = building(await repo.build(found.unitId), taskId);
    if (current === undefined) return refuse("round-not-open");
    const { build, state } = current;
    const attempt = (await repo.attemptsOfUnit(build.unitId)).findLast(
      (a) => a.budgetFrom === build.budgetFrom && a.round === state.round && a.taskId === taskId,
    );
    if (attempt === undefined) throw new Error("a building round has no attempt");
    await repo.putAttempt({ ...attempt, report: report.value });
    await repo.putBuild({ ...build, state: { ...state, reported: true } });
    return ok({ round: state.round, unitId: build.unitId });
  });
}

export async function submitReport(
  rt: LoopRuntime,
  taskId: string,
  raw: unknown,
): Async<Reported, BuildingCode | "invalid-report" | "dirty-worktree"> {
  const found = await readRepo(rt).buildByTask(taskId);
  return inBuildSpan(rt, "submit_report", found, (build) => storeReport(rt, build, taskId, raw));
}

async function storeQuestion(
  rt: LoopRuntime,
  found: Build,
  taskId: string,
  question: string,
): Async<void, "round-not-open" | "invalid-question"> {
  if (building(found, taskId) === undefined) return refuse("round-not-open");
  if (!isAgentText(question)) return refuse("invalid-question");
  const unit = await unitOf(rt, found);
  const message = questionMessage(unit?.name ?? found.unitId, question);
  const key = inputKeys.question(rt.ids.next("event"));
  const answerable = (await rt.changes.get(found.changeId))?.mainSession !== undefined;
  return inUnit(rt, async (repo, uow) => {
    const current = building(await repo.build(found.unitId), taskId);
    if (current === undefined) return refuse("round-not-open");
    const { build, state } = current;
    if (answerable) {
      const counters = { ...state.counters, asked: true };
      await repo.putBuild({ ...build, state: { ...state, counters } });
    }
    await uow.enqueueEffect(messageEffect(build.changeId, message, key));
    return ok(undefined);
  });
}

export async function askParent(
  rt: LoopRuntime,
  taskId: string,
  question: string,
): Async<void, BuildingCode | "invalid-question"> {
  const found = await readRepo(rt).buildByTask(taskId);
  return inBuildSpan(rt, "ask_parent", found, (build) =>
    storeQuestion(rt, build, taskId, question),
  );
}

/**
 * Ends the wait for an answer and allows one reminder again; false when the build is no longer
 * building in `taskId`.
 */
function clearAsked(rt: LoopRuntime, unitId: UnitId, taskId: string): Promise<boolean> {
  return inUnit(rt, async (repo) => {
    const current = building(await repo.build(unitId), taskId);
    if (current === undefined) return false;
    const { build, state } = current;
    if (state.counters.asked) {
      const counters = { ...state.counters, asked: false, reminded: false };
      await repo.putBuild({ ...build, state: { ...state, counters } });
    }
    return true;
  });
}

/**
 * Clears the wait before enqueuing the note, so that a note which never arrives leaves the build
 * to the reminder. No turn end is answered while the note is on its way.
 */
async function deliverNote(
  rt: LoopRuntime,
  unitId: UnitId,
  text: string,
): Async<void, "round-not-open" | "invalid-note"> {
  const current = building(await readRepo(rt).build(unitId));
  if (current === undefined) return refuse("round-not-open");
  if (!isAgentText(text)) return refuse("invalid-note");
  const { build, state } = current;
  const session = await latestSession(rt, build, state.taskId);
  if (session === undefined) return refuse("round-not-open");
  const arrived = rt.notes.enter(unitId);
  try {
    if (!(await clearAsked(rt, unitId, state.taskId))) return refuse("round-not-open");
    const sent = await rt.sessions.enqueue(session.id, {
      projectId: build.projectId,
      class: "instruction",
      text: withData("A note from the main agent about your unit.", "note", text),
      key: inputKeys.note(rt.ids.next("event")),
    });
    return sent.ok ? ok(undefined) : refuse("round-not-open");
  } finally {
    arrived();
  }
}

export async function sendNote(
  rt: LoopRuntime,
  unitId: UnitId,
  text: string,
): Async<void, BuildingCode | "invalid-note"> {
  const found = await readRepo(rt).build(unitId);
  return inBuildSpan(rt, "send_note", found, () => deliverNote(rt, unitId, text));
}

/** Every attempt of the change's units, by unit, budget, round and session. */
export function attempts(rt: LoopRuntime, changeId: ChangeId): Promise<readonly Attempt[]> {
  return rt.tracer.span("fix_loop.attempts", () => readRepo(rt).attemptsOfChange(changeId), {
    "change.id": changeId,
  });
}
