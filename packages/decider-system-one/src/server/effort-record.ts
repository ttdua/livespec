import type { Effort } from "@livespec/contracts";
import type { EffortParameters } from "../domain/effort-params.ts";
import type { DecisionRecord } from "../domain/records.ts";
import { RUBRIC_VERSION } from "../domain/rubric.ts";
import type { DecisionDraft } from "./decision-events.ts";
import type { DecisionContext, DecisionOutcome, EffortChoice } from "./types.ts";

type Base = { ctx: DecisionContext; requestId: string; params: EffortParameters };

function baseDraft({
  ctx,
  requestId,
}: Base): Omit<DecisionDraft, "entry" | "failedEntries" | "answer" | "reason"> {
  return {
    projectId: ctx.projectId,
    ...(ctx.changeId === undefined ? {} : { changeId: ctx.changeId }),
    ...(ctx.sessionId === undefined ? {} : { sessionId: ctx.sessionId }),
    kind: "effort",
    mode: ctx.mode,
    rubricVersion: RUBRIC_VERSION,
    ...(ctx.triggers.length === 0
      ? {}
      : { triggers: ctx.triggers.map((t) => ({ kind: t.kind, id: t.id })) }),
    requestId,
  };
}

/** Answered by an entry: keeps the probabilities, score, parameters and level for tuning. */
export function answeredDraft(
  base: Base,
  entry: string,
  failed: readonly string[],
  answer: { effort: Effort; reason: string },
  choice: EffortChoice,
): DecisionDraft {
  return {
    ...baseDraft(base),
    entry,
    failedEntries: failed,
    answer,
    reason: choice.reason,
    effort: {
      ...(choice.probabilities === undefined ? {} : { probabilities: choice.probabilities }),
      ...(choice.score === undefined ? {} : { score: choice.score }),
      params: base.params,
      level: choice.level,
      noop: choice.noop,
      ...(choice.risk === undefined ? {} : { risk: choice.risk }),
    },
  };
}

/** Fixed by policy (entry `rules`, no call) or kept after every entry failed (answer `null`). */
export function ruledDraft(
  base: Base,
  failed: readonly string[],
  choice: EffortChoice,
  fixed: boolean,
): DecisionDraft {
  return {
    ...baseDraft(base),
    entry: "rules",
    failedEntries: failed,
    answer: fixed ? { effort: choice.level, reason: choice.reason } : null,
    reason: choice.reason,
    effort: { params: base.params, level: choice.level, noop: choice.noop },
  };
}

/** The outcome a recorded decision stands for (a repeated trigger id). */
export function outcomeOfRecord(record: DecisionRecord): DecisionOutcome<EffortChoice> {
  const effort = record.effort;
  if (effort === undefined) throw new Error(`effort record ${record.id} has no effort payload`);
  const value: EffortChoice = {
    level: effort.level,
    noop: effort.noop,
    reason: record.reason,
    ...(effort.score === undefined ? {} : { score: effort.score }),
    ...(effort.probabilities === undefined ? {} : { probabilities: effort.probabilities }),
    ...(effort.risk === undefined ? {} : { risk: effort.risk }),
  };
  const source = record.entry !== "rules" ? "decider" : record.answer === null ? "kept" : "rules";
  return {
    value,
    source,
    entry: record.entry,
    failedEntries: record.failedEntries,
    recordId: record.id,
  };
}
