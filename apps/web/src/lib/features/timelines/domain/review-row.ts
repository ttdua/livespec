import type { RoundView } from "@livespec/reviews";
import { reviewKey } from "./row-keys.ts";
import { counted, numbered } from "./row-parts.ts";
import type { TimelineRow } from "./types.ts";

export const reviewTitle = (round: RoundView): string =>
  numbered(round.persona === undefined ? "Review" : `Review · ${round.persona}`, round.number);

/** The round is over, completed or cancelled, and every finding is closed. */
export const isReviewSettled = (round: RoundView): boolean =>
  round.state !== "open" && round.findings.every((f) => f.disposition !== undefined);

const OUTCOMES = {
  open: "current",
  completed: "done",
  cancelled: "stopped",
} as const satisfies Readonly<Record<RoundView["state"], TimelineRow["outcome"]>>;

/** `Clean`, the number of findings or `Cancelled`; `undefined` while the round is open. */
export function reviewResult(round: RoundView): string | undefined {
  if (round.state === "open") return undefined;
  if (round.state === "cancelled") return "Cancelled";
  return round.findings.length === 0 ? "Clean" : counted(round.findings.length, "finding");
}

export function reviewRow(round: RoundView): TimelineRow {
  const note = reviewResult(round);
  return {
    key: reviewKey(round.id),
    kind: "review",
    title: reviewTitle(round),
    iteration: round.number,
    outcome: OUTCOMES[round.state],
    ...(note === undefined ? {} : { note }),
    actor: "agent",
    at: round.openedAt.toISOString(),
    waiting: false,
    sessionId: round.reviewerSession,
    final: isReviewSettled(round),
    children: [],
    units: [],
  };
}
