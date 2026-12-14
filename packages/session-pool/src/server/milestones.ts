import type { Effort, ModelRef } from "@livespec/contracts";
import { isMilestoneKind } from "@livespec/decider-system-one";
import type { DecisionContext } from "@livespec/decider-system-one/server";
import type { Input } from "@livespec/inputs";
import { EFFORTS } from "@livespec/contracts";
import { milestoneEligible } from "../domain/milestone.ts";
import type { SessionRecord, StoredTrigger, TriggerOutcome } from "../store/index.ts";
import { appendEffort } from "./activity-log.ts";
import type { PoolCore } from "./context.ts";
import { decisionIdOf } from "./decision-id.ts";
import { tracedCommand } from "./traced.ts";
import { ok } from "@livespec/contracts";

export type OpenMilestone = { readonly index: number; readonly input: Input };

async function modelOf(core: PoolCore, rec: SessionRecord) {
  if (rec.agentId === null || rec.model === null) return undefined;
  const models = await core.deps.pools.listModels(rec.agentId);
  return models.find((m) => m.ref.modelId === rec.model?.modelId);
}

async function eligible(core: PoolCore, rec: SessionRecord): Promise<boolean> {
  const model = await modelOf(core, rec);
  return milestoneEligible({ role: rec.role, breaksCache: model?.breaksCache === true });
}

async function decideOnce(
  core: PoolCore,
  m: StoredTrigger,
  outcome: TriggerOutcome,
  decisionId: string | null = null,
): Promise<void> {
  await core.deps.repo.decideTriggers([m.inputId], outcome, core.deps.clock.now(), decisionId);
}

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
  const canChange = await eligible(core, rec);
  for (const [index, input] of queued.entries()) {
    if (index < from) continue;
    const m = await core.deps.repo.triggerOf(input.id);
    if (m === undefined || m.outcome !== null || !isMilestoneKind(m.trigger.kind)) continue;
    if (!canChange) {
      await decideOnce(core, m, "kept");
      continue;
    }
    return { index, input };
  }
  return undefined;
}

/** The new level when the decision changes it, and the record of the decision when one was made. */
type Asked = { readonly level?: Effort; readonly decisionId: string | null };

async function askEffort(
  core: PoolCore,
  rec: SessionRecord,
  m: StoredTrigger,
  text: string,
  current: Effort,
  model: ModelRef,
): Promise<Asked> {
  const { deps } = core;
  const offered = await deps.pools.offeredEfforts(model);
  const ctx: DecisionContext = {
    projectId: rec.projectId,
    ...(rec.subject.kind === "change" ? { changeId: rec.subject.id } : {}),
    sessionId: rec.id,
    mode: (await deps.projects.settings(rec.projectId)).mode,
    riskSignals: [],
    supportedEfforts: offered,
    sessionKind: rec.role === "shaping" ? "shaping" : "main",
    breaksCache: false,
    triggers: [{ kind: m.trigger.kind, id: m.trigger.id, text }],
    current,
    highest: offered.at(-1) ?? EFFORTS[EFFORTS.length - 1] ?? current,
  };
  const decided = await deps.deciders.decideEffort(
    {
      requestId: `session:${rec.id}:milestone:${m.trigger.id}`,
      sessionId: rec.id,
      currentEffort: current,
      offeredEfforts: offered,
      context: "",
    },
    ctx,
  );
  if (!decided.ok) return { decisionId: null };
  const choice = decided.value.value;
  const decisionId = decisionIdOf(decided.value.recordId);
  return choice.noop || choice.level === current
    ? { decisionId }
    : { level: choice.level, decisionId };
}

/** Decides the milestone once: asks for an effort, sends it when it differs, stores it. */
export async function applyMilestone(
  core: PoolCore,
  rec: SessionRecord,
  input: Input,
): Promise<void> {
  const { deps } = core;
  const m = await deps.repo.triggerOf(input.id);
  if (m === undefined || m.outcome !== null) return;
  await tracedCommand(
    deps.tracer,
    "effort",
    { "session.id": rec.id, "milestone.kind": m.trigger.kind },
    async (span) => {
      const current = rec.effort;
      if (current === null || rec.model === null) {
        await decideOnce(core, m, "kept");
        return ok(undefined);
      }
      const { level, decisionId } = await askEffort(core, rec, m, input.text, current, rec.model);
      if (level === undefined) {
        await decideOnce(core, m, "kept", decisionId);
        return ok(undefined);
      }
      const sent = await deps.port.setEffort(rec.id, level);
      if (!sent.ok) {
        deps.logger.warn("effort change failed", { sessionId: rec.id, code: sent.error.code });
        span.setAttribute("error.code", sent.error.code);
        await decideOnce(core, m, "failed", decisionId);
        return ok(undefined);
      }
      await deps.repo.setEffort(rec.id, level);
      const live = core.live.get(rec.id);
      if (live !== undefined) live.effortChanged = true;
      await appendEffort(core, rec, { from: current, to: level });
      await decideOnce(core, m, "changed", decisionId);
      return ok(undefined);
    },
  );
}
