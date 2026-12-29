import type { SessionRecord } from "../store/index.ts";
import type { PoolCore } from "./context.ts";
import { wakingInputs } from "./queued.ts";

const TEXT = "The app restarted while you were working. Continue your task.";

/**
 * Queues the signal to continue for a session stored `running` before its resume, unless it waits
 * after an interrupt or an Input that wakes it is already queued. Rejects when the signal cannot be
 * queued. Call only under the session's serial chain, after the requeue and before the session is
 * stored `idle`.
 */
export async function continueCutTurn(core: PoolCore, rec: SessionRecord): Promise<void> {
  const { queue, logger } = core.deps;
  if (rec.state !== "running" || rec.holdAfter !== null) return;
  if ((await wakingInputs(core, rec)).length > 0) return;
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
    throw new Error("continue signal not queued");
  }
}
