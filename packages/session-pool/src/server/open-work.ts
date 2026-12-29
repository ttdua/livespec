import type { SessionId } from "@livespec/contracts";
import { errorName } from "../error-name.ts";
import type { SessionRecord } from "../store/index.ts";
import type { PoolCore } from "./context.ts";

/**
 * Whether the work of session `s`, stored or about to be, is open. Never rejects: work whose state
 * cannot be read counts as open, with one warning per session.
 */
export async function isWorkOpen(
  core: PoolCore,
  s: SessionId,
  { subject, taskId }: Pick<SessionRecord, "subject" | "taskId">,
): Promise<boolean> {
  try {
    return await core.deps.openWork({ subject, taskId });
  } catch (error) {
    if (!core.decisions.warnedOpenWork(s)) {
      core.decisions.markWarnedOpenWork(s);
      core.deps.logger.warn("open work not read", { sessionId: s, error: errorName(error) });
    }
    return true;
  }
}
