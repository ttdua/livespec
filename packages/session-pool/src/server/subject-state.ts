import type { Priority } from "@livespec/contracts";
import type { SessionSubject } from "../domain/values.ts";
import type { SessionRepository } from "../store/index.ts";

/** Priority and pause a new session of the subject starts with: those of its latest stored session. */
export async function subjectState(
  repo: SessionRepository,
  subject: SessionSubject,
): Promise<{ readonly priority: Priority; readonly paused: boolean }> {
  const latest = (await repo.listBySubject(subject)).at(-1);
  return { priority: latest?.priority ?? "normal", paused: latest?.paused ?? false };
}
