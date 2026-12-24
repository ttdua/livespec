import type { SessionId } from "@livespec/contracts";
import type { SessionFacts } from "./types.ts";

type TaskSession = Pick<SessionFacts, "id" | "taskId">;

/** The ids of `session` and of every session a restart opened or replaced under the same task. */
export function sessionsOfTask(
  session: TaskSession,
  sessions: readonly TaskSession[],
): ReadonlySet<SessionId> {
  const same = sessions.filter((s) => s.taskId === session.taskId);
  return new Set([session.id, ...same.map((s) => s.id)]);
}

/** The latest of `sessions`, oldest first, that works on the task of session `id`; else `id`. */
export function latestOfTask(id: SessionId, sessions: readonly TaskSession[]): SessionId {
  const recorded = sessions.find((s) => s.id === id);
  if (recorded === undefined) return id;
  return sessions.findLast((s) => s.taskId === recorded.taskId)?.id ?? id;
}
