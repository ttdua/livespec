import { ok } from "@livespec/contracts";
import { isMilestoneKind } from "@livespec/decider-system-one";
import type { Input } from "@livespec/inputs";
import type { SessionRecord, StoredTrigger } from "../store/index.ts";
import type { PoolCore } from "./context.ts";
import { applyAsked, settleTriggers } from "./effort-apply.ts";
import { askEffort, canChangeEffort } from "./effort-ask.ts";
import { tracedCommand } from "./traced.ts";

export type OpenMilestone = { readonly index: number; readonly input: Input };

/**
 * The first queued Input whose milestone is still open. A milestone the session cannot take
 * (subagent, flagged model) is settled as kept on the way, so its Input is delivered at once.
 */
export async function firstOpenMilestone(
  core: PoolCore,
  rec: SessionRecord,
  queued: readonly Input[],
  from = 0,
): Promise<OpenMilestone | undefined> {
  const canChange = await canChangeEffort(core, rec);
  for (const [index, input] of queued.entries()) {
    if (index < from) continue;
    const m = await core.deps.repo.triggerOf(input.id);
    if (m === undefined || m.outcome !== null || !isMilestoneKind(m.trigger.kind)) continue;
    if (!canChange) {
      await settleTriggers(core, [m], "kept");
      continue;
    }
    return { index, input };
  }
  return undefined;
}

/**
 * A batch decision running for the session is applied here, on the chain, before the milestone is
 * decided. Awaits the decision promise (never the chain); the batch's own continuation then skips.
 */
async function awaitRunningBatch(core: PoolCore, rec: SessionRecord): Promise<SessionRecord> {
  const claim = core.live.get(rec.id)?.effortBatch;
  if (claim === undefined) return rec;
  const done = await claim.decision;
  if (!claim.applied) {
    claim.applied = true;
    await applyAsked(core, rec, done.triggers, done.asked);
  }
  return (await core.deps.repo.find(rec.id)) ?? rec;
}

/** Asks for the milestone and the triggers still undecided, applies the answer, settles them all. */
async function decideMilestone(
  core: PoolCore,
  rec: SessionRecord,
  m: StoredTrigger,
  span: Parameters<Parameters<typeof tracedCommand>[3]>[0],
): Promise<void> {
  const batch = [m, ...(await core.deps.repo.undecidedTriggers(rec.id))];
  if (rec.effort === null || rec.model === null) {
    await settleTriggers(core, batch, "kept");
    return;
  }
  const asked = await askEffort(core, rec, batch, rec.effort, rec.model);
  await applyAsked(core, rec, batch, asked, span);
}

/** Decides the milestone once, with the triggers pending beside it. */
export async function applyMilestone(
  core: PoolCore,
  rec: SessionRecord,
  input: Input,
): Promise<void> {
  const { deps } = core;
  const settled = await awaitRunningBatch(core, rec);
  const m = await deps.repo.triggerOf(input.id);
  if (m === undefined || m.outcome !== null) return;
  await tracedCommand(
    deps.tracer,
    "effort",
    { "session.id": rec.id, "milestone.kind": m.trigger.kind },
    async (span) => {
      await decideMilestone(core, settled, m, span);
      return ok(undefined);
    },
  );
}
