import { EFFORTS, isMilestoneKind, type Effort, type ModelRef } from "@livespec/contracts";
import type { DecisionContext } from "@livespec/decider-system-one/server";
import { milestoneEligible } from "../domain/milestone.ts";
import { errorName } from "../error-name.ts";
import type { SessionRecord, StoredTrigger } from "../store/index.ts";
import type { PoolCore } from "./context.ts";
import { decisionIdOf } from "./decision-id.ts";
import { effortContextOf } from "./effort-context.ts";
import { sessionRiskSignals } from "./risk-signals.ts";

/** The new level when the decision changes it, and the record of the decision when one was made. */
export type Asked = { readonly level?: Effort; readonly decisionId: string | null };

/** Whether the session may have its effort changed (role and model). */
export async function canChangeEffort(core: PoolCore, rec: SessionRecord): Promise<boolean> {
  if (rec.agentId === null || rec.model === null) {
    return milestoneEligible({ role: rec.role, breaksCache: false });
  }
  const models = await core.deps.pools.listModels(rec.agentId);
  const model = models.find((m) => m.ref.modelId === rec.model?.modelId);
  return milestoneEligible({ role: rec.role, breaksCache: model?.breaksCache === true });
}

/** The text of the Input a trigger came with; empty when the Input is gone or cannot be read. */
async function textOf(core: PoolCore, t: StoredTrigger): Promise<string> {
  try {
    const got = await core.deps.queue.get(t.inputId);
    return got.ok ? got.value.text : "";
  } catch (error) {
    core.deps.logger.warn("trigger text not read, deciding without it", {
      sessionId: t.sessionId,
      inputId: t.inputId,
      error: errorName(error),
    });
    return "";
  }
}

function requestIdOf(rec: SessionRecord, triggers: readonly StoredTrigger[]): string {
  const milestone = triggers.find((t) => isMilestoneKind(t.trigger.kind));
  if (milestone !== undefined) return `session:${rec.id}:milestone:${milestone.trigger.id}`;
  const ids = triggers.map((t) => t.trigger.id).toSorted();
  return `session:${rec.id}:effort:${ids.join(",")}`;
}

/** Asks the decider for the effort of a batch of triggers; a failed decision keeps the level. */
export async function askEffort(
  core: PoolCore,
  rec: SessionRecord,
  triggers: readonly StoredTrigger[],
  current: Effort,
  model: ModelRef,
): Promise<Asked> {
  const { deps } = core;
  const offered = await deps.pools.offeredEfforts(model);
  const texts = await Promise.all(triggers.map((t) => textOf(core, t)));
  const signals = await sessionRiskSignals(core, rec);
  const ctx: DecisionContext = {
    projectId: rec.projectId,
    ...(rec.subject.kind === "change" ? { changeId: rec.subject.id } : {}),
    sessionId: rec.id,
    mode: (await deps.projects.settings(rec.projectId)).mode,
    riskSignals: signals,
    supportedEfforts: offered,
    sessionKind: rec.role === "shaping" ? "shaping" : "main",
    breaksCache: false,
    triggers: triggers.map((t, i) => ({
      kind: t.trigger.kind,
      id: t.trigger.id,
      text: texts[i] ?? "",
    })),
    current,
    highest: offered.at(-1) ?? EFFORTS[EFFORTS.length - 1] ?? current,
  };
  const work = await effortContextOf(core, rec, triggers, signals);
  const decided = await deps.deciders.decideEffort(
    {
      requestId: requestIdOf(rec, triggers),
      sessionId: rec.id,
      currentEffort: current,
      offeredEfforts: offered,
      context: "",
      ...work,
    },
    ctx,
  );
  if (!decided.ok) return { decisionId: null };
  const choice = decided.value.value;
  const decisionId = decisionIdOf(decided.value.recordId);
  // A replayed decision covered no new trigger: it must not move the level again.
  return decided.value.replayed === true || choice.noop || choice.level === current
    ? { decisionId }
    : { level: choice.level, decisionId };
}
