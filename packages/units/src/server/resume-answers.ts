import type { ChangeId, RequestId } from "@livespec/contracts";
import { transact, type EffectHandler } from "@livespec/store";
import { readRepo, type UnitsServiceDeps } from "./deps.ts";
import { errorNameOf } from "./error-name.ts";
import type { RequestOutcome, UnitRepository } from "./ports.ts";
import { applyOutcome } from "./request-answers.ts";
import { endStuckEpisodes } from "./stuck-episodes.ts";

export const RESUME_ANSWERS_EFFECT = "units.resume";

/** One key, so that at most one recovery effect is outstanding. */
const RESUME_ANSWERS_KEY = "units-resume";

type AwaitedRequests = Awaited<ReturnType<UnitRepository["awaitedRequests"]>>;

type FailureCode = "answers-unread" | "answer-unread" | "change-unread" | "answer-failed";

function warnNotApplied(
  deps: UnitsServiceDeps,
  code: FailureCode,
  error: unknown,
  ids: { changeId?: ChangeId; requestId?: RequestId } = {},
): void {
  deps.logger.warn("units request answer not applied", {
    ...ids,
    code,
    errorName: errorNameOf(error),
  });
}

/** `read`, or undefined after a logged failure. */
async function readOrWarn<T>(
  deps: UnitsServiceDeps,
  read: () => Promise<T>,
): Promise<T | undefined> {
  try {
    return await read();
  } catch (error) {
    warnNotApplied(deps, "answers-unread", error);
    return undefined;
  }
}

/** The requests of started changes, those changes, and how many changes could not be read. */
async function ofStartedChanges(deps: UnitsServiceDeps, awaited: AwaitedRequests) {
  const kept: RequestId[] = [];
  const started = new Set<ChangeId>();
  let unread = 0;
  for (const { changeId, requestId } of awaited) {
    try {
      if ((await deps.changes.get(changeId))?.stage !== "started") continue;
      kept.push(requestId);
      started.add(changeId);
    } catch (error) {
      unread += 1;
      warnNotApplied(deps, "change-unread", error, { changeId, requestId });
    }
  }
  return { kept, started, unread };
}

/** Whether the outcome was applied; a failure is logged, not thrown. */
async function tryApply(
  deps: UnitsServiceDeps,
  requestId: RequestId,
  outcome: RequestOutcome,
): Promise<boolean> {
  try {
    await applyOutcome(deps, requestId, outcome);
    return true;
  } catch (error) {
    warnNotApplied(deps, "answer-failed", error, { requestId });
    return false;
  }
}

/** How many of the outcomes of `ids` failed to apply. */
async function applyEach(
  deps: UnitsServiceDeps,
  ids: readonly RequestId[],
  outcomes: ReadonlyMap<RequestId, RequestOutcome>,
): Promise<number> {
  let failed = 0;
  for (const id of ids) {
    const outcome = outcomes.get(id);
    if (outcome !== undefined && !(await tryApply(deps, id, outcome))) failed += 1;
  }
  return failed;
}

/** How many ended stuck episodes of `changeIds` could not be checked or ended. */
async function checkEach(deps: UnitsServiceDeps, changeIds: ReadonlySet<ChangeId>) {
  let failed = 0;
  for (const changeId of changeIds) failed += await endStuckEpisodes(deps, changeId);
  return failed;
}

/** Applies the outcomes of `ids` that can be read; returns how many reads or items failed. */
async function applyOutcomesOf(deps: UnitsServiceDeps, ids: readonly RequestId[]): Promise<number> {
  const outcomes = await readOrWarn(deps, () => deps.answers.outcomes(ids));
  if (outcomes === undefined) return 1;
  for (const { requestId, error } of outcomes.unread) {
    warnNotApplied(deps, "answer-unread", error, { requestId });
  }
  return outcomes.unread.length + (await applyEach(deps, ids, outcomes.ended));
}

/**
 * Ends the stuck episodes that are over, then applies every missed outcome of a started change;
 * returns how many reads, checks or items failed.
 */
async function applyMissed(deps: UnitsServiceDeps): Promise<number> {
  const awaited = await readOrWarn(deps, () => readRepo(deps).awaitedRequests());
  if (awaited === undefined) return 1;
  const { kept, started, unread } = await ofStartedChanges(deps, awaited);
  if (kept.length === 0) return unread;
  const unchecked = await checkEach(deps, started);
  return unread + unchecked + (await applyOutcomesOf(deps, kept));
}

/** Leaves one outstanding effect that runs the recovery again. */
async function storeResume(deps: UnitsServiceDeps): Promise<void> {
  await transact(deps.db, deps.clock, (uow) =>
    uow.rearmEffect({
      kind: RESUME_ANSWERS_EFFECT,
      idempotencyKey: RESUME_ANSWERS_KEY,
      payload: {},
    }),
  );
}

/** Applies one outcome; a failure is logged and left to a `units.resume` effect. */
export async function applyOrDefer(
  deps: UnitsServiceDeps,
  requestId: RequestId,
  outcome: RequestOutcome,
): Promise<void> {
  if (!(await tryApply(deps, requestId, outcome))) await storeResume(deps);
}

/**
 * Ends the stuck episodes of a change that are over; a failure is left to a `units.resume`
 * effect.
 */
export async function checkEpisodesOrDefer(
  deps: UnitsServiceDeps,
  changeId: ChangeId,
): Promise<void> {
  if ((await endStuckEpisodes(deps, changeId)) > 0) await storeResume(deps);
}

/**
 * Ends the stuck episodes that are over and applies the missed outcomes of the awaited requests of
 * started changes; failures are logged and left to one `units.resume` effect. Rejects only when
 * that effect cannot be stored.
 */
export async function resumeAnswers(deps: UnitsServiceDeps): Promise<void> {
  if ((await applyMissed(deps)) > 0) await storeResume(deps);
}

/**
 * The handler of the `units.resume` effect: runs the recovery of `resumeAnswers` again and throws
 * an error carrying a count only while something still fails, so the dispatcher retries it.
 */
export function unitEffectHandlers(
  deps: UnitsServiceDeps,
): Readonly<Record<typeof RESUME_ANSWERS_EFFECT, EffectHandler>> {
  return {
    [RESUME_ANSWERS_EFFECT]: async () => {
      const failed = await applyMissed(deps);
      if (failed > 0) throw new Error(`units recovery failed: ${failed}`);
    },
  };
}
