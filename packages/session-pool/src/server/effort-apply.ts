import type { Effort, Span } from "@livespec/contracts";
import type { SessionRecord, StoredTrigger, TriggerOutcome } from "../store/index.ts";
import { appendEffort } from "./activity-log.ts";
import type { PoolCore } from "./context.ts";
import type { Asked } from "./effort-ask.ts";

/** Stores the outcome of every trigger of a decided batch. */
export async function settleTriggers(
  core: PoolCore,
  triggers: readonly StoredTrigger[],
  outcome: TriggerOutcome,
  decisionId: string | null = null,
): Promise<void> {
  if (triggers.length === 0) return;
  await core.deps.repo.decideTriggers(
    triggers.map((t) => t.inputId),
    outcome,
    core.deps.clock.now(),
    decisionId,
  );
}

/** Sends the level to the agent and stores it; `false` when the agent refused. */
export async function sendEffort(
  core: PoolCore,
  rec: SessionRecord,
  from: Effort,
  to: Effort,
  span?: Span,
): Promise<boolean> {
  const { deps } = core;
  const sent = await deps.port.setEffort(rec.id, to);
  if (!sent.ok) {
    deps.logger.warn("effort change failed", { sessionId: rec.id, code: sent.error.code });
    span?.setAttribute("error.code", sent.error.code);
    return false;
  }
  await deps.repo.setEffort(rec.id, to);
  const live = core.live.get(rec.id);
  if (live !== undefined) live.effortChanged = true;
  await appendEffort(core, rec, { from, to });
  await core.events.stateChanged(rec, rec.state);
  return true;
}

/** Applies a decision to the session and settles the triggers it covered. Call under the chain. */
export async function applyAsked(
  core: PoolCore,
  rec: SessionRecord,
  triggers: readonly StoredTrigger[],
  asked: Asked,
  span?: Span,
): Promise<void> {
  const current = rec.effort;
  if (asked.level === undefined || current === null) {
    await settleTriggers(core, triggers, "kept", asked.decisionId);
    return;
  }
  const changed = await sendEffort(core, rec, current, asked.level, span);
  await settleTriggers(core, triggers, changed ? "changed" : "failed", asked.decisionId);
}
