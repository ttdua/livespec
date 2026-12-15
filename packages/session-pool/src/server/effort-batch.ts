import { errorName } from "../error-name.ts";
import { isLive } from "../domain/session.ts";
import type { SessionRecord, StoredTrigger } from "../store/index.ts";
import type { PoolCore } from "./context.ts";
import { applyAsked, settleTriggers } from "./effort-apply.ts";
import { askEffort, canChangeEffort, type Asked } from "./effort-ask.ts";
import type { EffortBatch, LiveSession } from "./live-sessions.ts";
import { ok } from "@livespec/contracts";
import { firstOpenMilestone } from "./milestones.ts";
import { tracedCommand } from "./traced.ts";

/** The decider call of a batch; it never rejects, a failure keeps the level. */
function decideBatch(
  core: PoolCore,
  rec: SessionRecord,
  triggers: readonly StoredTrigger[],
): Promise<Asked> {
  const { effort, model } = rec;
  if (effort === null || model === null) return Promise.resolve({ decisionId: null });
  return askEffort(core, rec, triggers, effort, model).catch((error: unknown) => {
    core.deps.logger.warn("effort batch failed", { sessionId: rec.id, error: errorName(error) });
    return { decisionId: null };
  });
}

/** Applies the finished decision on the chain, unless the milestone path did or the session is gone. */
async function applyBatch(
  core: PoolCore,
  id: SessionRecord["id"],
  live: LiveSession,
  claim: EffortBatch,
  triggers: readonly StoredTrigger[],
  asked: Asked,
): Promise<void> {
  try {
    if (claim.applied || core.flags.disposed || core.live.get(id) !== live) return;
    const rec = await core.deps.repo.find(id);
    if (rec === undefined || !isLive(rec.state)) return;
    claim.applied = true;
    await tracedCommand(
      core.deps.tracer,
      "effort",
      { "session.id": id, "trigger.count": triggers.length },
      async (span) => {
        await applyAsked(core, rec, triggers, asked, span);
        return ok(undefined);
      },
    );
  } finally {
    if (live.effortBatch === claim) live.effortBatch = undefined;
  }
}

/** Sets the session's claim on the pending triggers; only the decider call runs off the chain. */
function claimBatch(
  core: PoolCore,
  rec: SessionRecord,
  live: LiveSession,
  triggers: readonly StoredTrigger[],
): void {
  const decision = decideBatch(core, rec, triggers).then((asked) => ({ triggers, asked }));
  const claim: EffortBatch = { decision, applied: false };
  live.effortBatch = claim;
  void decision
    .then((done) =>
      core.serial.run(rec.id, () =>
        applyBatch(core, rec.id, live, claim, done.triggers, done.asked),
      ),
    )
    .catch((error: unknown) => {
      if (live.effortBatch === claim) live.effortBatch = undefined;
      core.deps.logger.warn("effort batch apply failed", {
        sessionId: rec.id,
        error: errorName(error),
      });
    });
}

/** Whether a milestone is still open among the Inputs queued for the session. */
async function hasOpenMilestone(core: PoolCore, rec: SessionRecord): Promise<boolean> {
  const queued = await core.deps.queue.list({ sessionId: rec.id }, { states: ["queued"] });
  return (await firstOpenMilestone(core, rec, queued)) !== undefined;
}

/**
 * Decides the triggers recorded so far at a step boundary (a finished tool call or a turn end).
 * Call under the session's chain; a running batch of the session is left alone.
 */
export async function onStepBoundary(
  core: PoolCore,
  id: SessionRecord["id"],
  turnEnded = false,
): Promise<void> {
  const live = core.live.get(id);
  if (live === undefined || live.effortBatch !== undefined || core.flags.disposed) return;
  const rec = await core.deps.repo.find(id);
  if (rec === undefined || !isLive(rec.state)) return;
  const triggers = await core.deps.repo.undecidedTriggers(id);
  if (triggers.length === 0) return;
  if (rec.effort === null || rec.model === null || !(await canChangeEffort(core, rec))) {
    await settleTriggers(core, triggers, "kept");
    return;
  }
  // At a turn end an open milestone is decided next and absorbs the pending triggers.
  if (turnEnded && (await hasOpenMilestone(core, rec))) return;
  claimBatch(core, rec, live, triggers);
}
