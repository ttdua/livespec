import type { ChangeId, RequestId, SessionId, ShapingId } from "@livespec/contracts";
import type { DecisionOption, Disposition, Finding, FindingDecision } from "./finding.ts";
import { route, type UnitFileSet } from "./route.ts";

export const DECISION_OPTIONS: readonly DecisionOption[] = [
  "fix-here",
  "new-change",
  "shaping",
  "skip",
];

const LABELS: Record<DecisionOption, string> = {
  "fix-here": "Fix in this change",
  "new-change": "New change",
  shaping: "Open a Shaping",
  skip: "Skip",
};

export type DecisionRequestOption = {
  id: DecisionOption;
  label: string;
  consequence: string;
  recommended: boolean;
  requiresNotes: boolean;
};

/** The `scope-decision` request content a `FindingDecisions` adapter opens. */
export type DecisionRequestContent = {
  kind: "scope-decision";
  ask: string;
  whyNow: string;
  ifNotAnswered: { blocking: true; onLater: string };
  options: DecisionRequestOption[];
  asker?: SessionId;
};

/** Builds the request content; without a main session the request has no asker. */
export function findingDecisionContent(
  req: {
    title: string;
    reason: string;
    consequences: Record<DecisionOption, string>;
    recommended?: DecisionOption;
  },
  mainSession?: SessionId,
): DecisionRequestContent {
  return {
    kind: "scope-decision",
    ask: `Finding: ${req.title}`,
    whyNow: req.reason,
    ifNotAnswered: { blocking: true, onLater: "the finding stays open and blocks the phase" },
    options: DECISION_OPTIONS.map((id) => ({
      id,
      label: LABELS[id],
      consequence: req.consequences[id],
      recommended: req.recommended === id,
      requiresNotes: id === "skip",
    })),
    ...(mainSession === undefined ? {} : { asker: mainSession }),
  };
}

const isFollowUp = (option: DecisionOption): boolean =>
  option === "new-change" || option === "shaping";

/** The decision answered `new-change` or `shaping` whose follow-up is not yet recorded. */
export function awaitingFollowUp(finding: Finding): FindingDecision | undefined {
  if (finding.disposition !== undefined) return undefined;
  return finding.decisions.find((d) => typeof d.state === "object" && isFollowUp(d.state.answered));
}

/** Why a new decision cannot be requested on the finding, if any. */
export function decisionRefusal(
  finding: Finding,
): "finding-closed" | "decision-pending" | undefined {
  if (finding.disposition !== undefined) return "finding-closed";
  const pending = finding.decisions.some((d) => d.state === "pending");
  return pending || awaitingFollowUp(finding) !== undefined ? "decision-pending" : undefined;
}

/** A disposition reason: the agent's reason, then the user's notes when given. */
export function decisionReason(reason: string, notes: string | undefined): string {
  return notes === undefined || notes.trim() === "" ? reason : `${reason}\n\nUser notes: ${notes}`;
}

export type DecisionAnswer = { option: DecisionOption; notes?: string } | "withdrawn";

/** The finding after an answer, and whether a follow-up effect must be enqueued. */
export type AnsweredDecision = { finding: Finding; followUp: boolean };

function withState(finding: Finding, n: number, state: FindingDecision["state"]): Finding {
  return { ...finding, decisions: finding.decisions.map((d) => (d.n === n ? { ...d, state } : d)) };
}

function rerouted(finding: Finding, units: readonly UnitFileSet[]): Finding["route"] {
  const loc = finding.location;
  return route({
    category: "defect",
    severity: finding.severity,
    subject: { kind: "change" },
    units,
    ...(loc.kind === "file" ? { path: loc.path } : {}),
  }).route;
}

function applyOption(
  finding: Finding,
  decision: FindingDecision,
  answer: { option: DecisionOption; notes?: string },
  ctx: { at: string; units: readonly UnitFileSet[] },
): AnsweredDecision {
  const choice = { ...finding, choice: answer.option };
  if (answer.option === "fix-here") {
    return { finding: { ...choice, route: rerouted(finding, ctx.units) }, followUp: false };
  }
  if (answer.option === "skip") {
    const reason = decisionReason(decision.reason, answer.notes);
    const disposition: Disposition = { kind: "rejected", reason, by: "user", at: ctx.at };
    const closed = { ...choice, disposition, itemVersion: finding.itemVersion + 1 };
    return { finding: closed, followUp: false };
  }
  return { finding: choice, followUp: true };
}

/**
 * Records the answer or withdrawal of the pending decision `requestId`. `undefined` when the
 * finding has no such pending decision (another request, or already recorded). An answer on a
 * closed finding is recorded and changes nothing else.
 */
export function answerDecision(
  finding: Finding,
  requestId: RequestId,
  answer: DecisionAnswer,
  ctx: { at: string; units: readonly UnitFileSet[] },
): AnsweredDecision | undefined {
  const decision = finding.decisions.find((d) => d.requestId === requestId);
  if (decision?.state !== "pending") return undefined;
  if (answer === "withdrawn") {
    return { finding: withState(finding, decision.n, "withdrawn"), followUp: false };
  }
  const state = {
    answered: answer.option,
    ...(answer.notes === undefined ? {} : { notes: answer.notes }),
  };
  const recorded = withState(finding, decision.n, state);
  if (finding.disposition !== undefined) return { finding: recorded, followUp: false };
  return applyOption(recorded, decision, answer, ctx);
}

export type FollowUpTarget =
  | { kind: "new-change"; changeId: ChangeId }
  | { kind: "needs-shaping"; shapingId: ShapingId };

const optionOf = (target: FollowUpTarget): DecisionOption =>
  target.kind === "new-change" ? "new-change" : "shaping";

/** Closes the finding with the created follow-up; `undefined` when nothing awaits it. */
export function recordFollowUp(
  finding: Finding,
  target: FollowUpTarget,
  at: string,
): Finding | undefined {
  const decision = awaitingFollowUp(finding);
  if (decision === undefined || typeof decision.state !== "object") return undefined;
  if (decision.state.answered !== optionOf(target)) return undefined;
  const reason = decisionReason(decision.reason, decision.state.notes);
  const disposition: Disposition = { ...target, reason, by: "user", at };
  return { ...finding, disposition, itemVersion: finding.itemVersion + 1 };
}
