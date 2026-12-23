import type { SessionRole } from "@livespec/contracts";
import { errorName } from "../error-name.ts";
import type { SessionRecord } from "../store/index.ts";
import type { PoolCore } from "./context.ts";
import { wakingInputs } from "./queued.ts";

const CONTINUED_ROLES: readonly SessionRole[] = ["implementer", "reviewer", "verifier"];

const TEXT = "The app restarted while you were working. Continue your task.";

/**
 * Queues the signal to continue for a subagent stored `running` before its resume, unless an Input
 * that wakes it is already queued. Never rejects; a failure is logged. Call only under the
 * session's serial chain, after the requeue.
 */
export async function continueCutTurn(core: PoolCore, rec: SessionRecord): Promise<void> {
  const { queue, logger } = core.deps;
  if (rec.state !== "running" || !CONTINUED_ROLES.includes(rec.role)) return;
  try {
    if ((await wakingInputs(core, rec.id)).length > 0) return;
    const prefix = `session:${rec.id}:continue:`;
    const held = await queue.list({ sessionId: rec.id });
    const earlier = held.filter((i) => i.idempotencyKey.startsWith(prefix)).length;
    const queued = await queue.enqueue({
      projectId: rec.projectId,
      sessionId: rec.id,
      class: "signal",
      text: TEXT,
      idempotencyKey: `${prefix}${earlier}`,
    });
    if (!queued.ok) {
      logger.warn("continue signal not queued", { sessionId: rec.id, code: queued.error.code });
    }
  } catch (error) {
    logger.warn("continue signal not queued", { sessionId: rec.id, error: errorName(error) });
  }
}
