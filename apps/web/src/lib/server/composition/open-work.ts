import { sqliteChangeRepositories } from "@livespec/changes";
import { sqliteFixLoopRepository } from "@livespec/fix-loop";
import { sqliteSurveyRepository } from "@livespec/scouts";
import type { SessionRecord } from "@livespec/session-pool";
import type { SessionPoolDeps } from "@livespec/session-pool/server";
import { sqliteShapingRepositories } from "@livespec/shapings";
import type { Store } from "./tokens.ts";

async function isSubjectOpen(store: Store, subject: SessionRecord["subject"]): Promise<boolean> {
  if (subject.kind === "change") {
    return (await sqliteChangeRepositories(store).get(subject.id))?.state.stage === "started";
  }
  return (await sqliteShapingRepositories(store).get(subject.id))?.state.stage === "active";
}

/** Whether a review dispatch or survey stored for the task has ended; `false` when none is stored. */
async function hasTaskEnded(store: Store, taskId: string): Promise<boolean> {
  const [dispatch, survey] = await Promise.all([
    sqliteFixLoopRepository(store).reviewByTask(taskId),
    sqliteSurveyRepository(store).byTask(taskId),
  ]);
  const reviewEnded = dispatch?.state.kind === "ended" || dispatch?.state.kind === "cancelled";
  return reviewEnded || (survey !== undefined && survey.state.kind !== "open");
}

/**
 * The session pool's open work, read from the store at each call: a started change or an active
 * Shaping, unless the review dispatch or survey of the task has ended.
 */
export function openWorkOf(store: Store): SessionPoolDeps["openWork"] {
  return async ({ subject, taskId }) =>
    (await isSubjectOpen(store, subject)) && !(await hasTaskEnded(store, taskId));
}
