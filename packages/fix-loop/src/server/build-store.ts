import type { ChangeId, UnitId } from "@livespec/contracts";
import { transact, type NewEffect } from "@livespec/store";
import type { Kysely } from "kysely";
import { isDeepStrictEqual } from "node:util";
import type { Attempt } from "../domain/attempt.ts";
import type { ActiveBuildState, Build, BuildState, StopRequest } from "../domain/build.ts";
import { stopFor } from "../domain/stops.ts";
import { sqliteFixLoopRepository } from "../store/fix-loop-repository.ts";
import type { FixLoopDb, FixLoopServiceDeps, FixLoopUnit } from "./deps.ts";
import type { FixLoopRepository } from "./ports.ts";

/** Repository on the outer store; never call it inside a unit (single connection). */
export const readRepo = (deps: Pick<FixLoopServiceDeps, "db">): FixLoopRepository =>
  sqliteFixLoopRepository(deps.db);

/** Repository bound to the unit's transaction. */
function unitRepo(uow: FixLoopUnit): FixLoopRepository {
  const trx: Kysely<FixLoopDb> = uow.trx;
  return sqliteFixLoopRepository(trx);
}

/** Runs `work` on the repository of one transaction. */
export async function inUnit<T>(
  deps: Pick<FixLoopServiceDeps, "db" | "clock">,
  work: (repo: FixLoopRepository, uow: FixLoopUnit) => Promise<T>,
): Promise<T> {
  const committed = await transact(deps.db, deps.clock, (uow: FixLoopUnit) =>
    work(unitRepo(uow), uow),
  );
  return committed.value;
}

/** What is written together with a build. */
export type BuildWrite = {
  readonly effects?: readonly NewEffect[];
  readonly attempt?: Attempt;
};

/** Writes `after` and `write` in one transaction, only when the stored build is still `before`. */
export function replaceBuild(
  deps: Pick<FixLoopServiceDeps, "db" | "clock">,
  before: Build,
  after: Build,
  write: BuildWrite = {},
): Promise<Build | "moved"> {
  return inUnit(deps, async (repo, uow) => {
    if (!isDeepStrictEqual(await repo.build(before.unitId), before)) return "moved";
    await repo.putBuild(after);
    if (write.attempt !== undefined) await repo.putAttempt(write.attempt);
    for (const effect of write.effects ?? []) await uow.enqueueEffect(effect);
    return after;
  });
}

/** Writes the next state, only when the stored build is still `before`. */
export function putBuildState(
  deps: Pick<FixLoopServiceDeps, "db" | "clock">,
  before: Build,
  next: BuildState,
  effects: readonly NewEffect[] = [],
): Promise<Build | "moved"> {
  return replaceBuild(deps, before, { ...before, state: next }, { effects });
}

/** The state of a build that is starting, building or finishing. */
export function activeState(build: Build): ActiveBuildState | undefined {
  const { state } = build;
  return state.kind === "ended" || state.kind === "halted" ? undefined : state;
}

/**
 * The task whose sessions are the build's implementer: that of the state, else the newest one
 * the current run opened.
 */
export function usedTask(build: Build, attempts: readonly Attempt[]): string | undefined {
  const state = activeState(build);
  if (state !== undefined && state.kind !== "starting" && state.taskId !== undefined) {
    return state.taskId;
  }
  const newest = attempts.at(-1);
  if (newest === undefined || newest.openedAt < build.dispatchedAt) return undefined;
  return newest.taskId;
}

async function storeStop(
  repo: FixLoopRepository,
  build: Build,
  reason: StopRequest,
): Promise<boolean> {
  const state = activeState(build);
  if (state === undefined || state.stop !== undefined) return false;
  await repo.putBuild({ ...build, state: { ...state, stop: reason } });
  return true;
}

/**
 * In one transaction, stores `stop` on each active build of the change that has none and for
 * which the stored facts give a reason. `leftBuildAt` is when the change was seen entering a
 * phase that is not of kind `build`; `stopped` hears each unit that got a stop. Returns every
 * unsettled unit of the change.
 */
export async function recordStops(
  deps: FixLoopServiceDeps,
  changeId: ChangeId,
  leftBuildAt?: Date,
  stopped?: (unitId: UnitId) => void,
): Promise<readonly UnitId[]> {
  const seen = await readRepo(deps).buildsOfChange(changeId);
  if (seen.length === 0) return [];
  const change = await deps.changes.get(changeId);
  const units = await deps.units.ofChange(changeId);
  return inUnit(deps, async (repo) => {
    const builds = await repo.buildsOfChange(changeId);
    for (const build of builds) {
      if (!seen.some((s) => s.unitId === build.unitId && s.run === build.run)) continue;
      const unit = units.find((u) => u.id === build.unitId);
      const left = leftBuildAt !== undefined && leftBuildAt >= build.dispatchedAt;
      const reason = stopFor({ build, change, unit }) ?? (left ? "phase-left" : undefined);
      if (reason !== undefined && (await storeStop(repo, build, reason))) stopped?.(build.unitId);
    }
    return builds.filter((b) => !b.settled).map((b) => b.unitId);
  });
}

/**
 * Stores the stop on the one active build that uses `taskId`, when it has none. Returns that
 * unit.
 */
export async function recordSessionStop(
  deps: FixLoopServiceDeps,
  taskId: string,
  reason: "interrupted" | "session-closed" | "no-model" | "no-sandbox",
): Promise<UnitId | undefined> {
  const found = await readRepo(deps).buildByTask(taskId);
  if (found === undefined) return undefined;
  return inUnit(deps, async (repo) => {
    const build = await repo.build(found.unitId);
    if (build === undefined || activeState(build) === undefined) return undefined;
    if (usedTask(build, await repo.attemptsOfUnit(build.unitId)) !== taskId) return undefined;
    await storeStop(repo, build, reason);
    return build.unitId;
  });
}
