import type { GATE_KIND_LIST, RequestOption, RequestView } from "@livespec/requests";
import type { AnswerMode, OptionView, RequestOutcome } from "./types.ts";

type GateKind = (typeof GATE_KIND_LIST)[number];

const GATES = {
  "shaping-review": true,
  "define-gate": true,
  "plan-gate": true,
  "ship-gate": true,
} as const satisfies Record<GateKind, true>;

export const optionViews = (options: readonly RequestOption[]): readonly OptionView[] =>
  options.map(({ id, label, consequence, recommended, requiresNotes }) => ({
    id,
    label,
    consequence,
    recommended,
    requiresNotes: requiresNotes === true,
  }));

function lastChanges(r: RequestView) {
  const round = r.rounds
    .filter((entry) => entry.outcome === "changes-requested")
    .toSorted((a, b) => a.round - b.round)
    .at(-1);
  return { notes: round?.notes ?? "", comments: round?.comments ?? [] };
}

function outcomeOf(
  r: RequestView,
  state: Exclude<RequestView["state"], { stage: "open" }>,
): RequestOutcome {
  if (state.stage === "withdrawn") {
    return { kind: "withdrawn", reason: state.reason, at: state.at.toISOString() };
  }
  if (state.stage === "changes-requested") {
    return { kind: "changes-requested", ...lastChanges(r), at: state.at.toISOString() };
  }
  const { optionId, ownAnswer, notes, comments, at } = state.answer;
  const text = ownAnswer ?? r.content.options.find((o) => o.id === optionId)?.label ?? "";
  return { kind: "answered", text, notes, comments, at: at.toISOString() };
}

/** What the bottom of the dialog is: the answer form, the awaited revision or the outcome. */
export function answerMode(r: RequestView): AnswerMode {
  if (r.state.stage !== "open") return { kind: "closed", outcome: outcomeOf(r, r.state) };
  if (r.state.awaitingRevision) return { kind: "awaiting", ...lastChanges(r) };
  return {
    kind: "form",
    options: optionViews(r.content.options),
    ownAnswer: r.content.allowOwnAnswer,
    requestChanges:
      Object.hasOwn(GATES, r.kind) && (r.kind === "shaping-review" || r.asker !== undefined),
    later: r.kind === "question" && !r.content.ifNotAnswered.blocking,
  };
}
