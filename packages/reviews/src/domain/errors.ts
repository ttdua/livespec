export type ReviewErrorCode =
  | "batch-too-large"
  | "invalid-round"
  | "change-not-active"
  | "unknown-unit"
  | "round-open"
  | "previous-round-open-findings"
  | "review-rounds-exhausted"
  | "round-not-found"
  | "round-not-open"
  | "finding-not-found"
  | "finding-closed"
  | "decision-pending"
  | "invalid-decision"
  | "decision-unavailable";

export type ItemRefusalCode =
  | "invalid-finding"
  | "invalid-verdict"
  | "invalid-rebuttal"
  | "invalid-disposition"
  | "finding-not-found"
  | "finding-closed"
  | "user-decision-required"
  | "decision-pending"
  | "invalid-target"
  | "target-not-open"
  | "fix-not-verified";

export type ItemRefusal = {
  index: number;
  code: ItemRefusalCode;
  issues?: { path: string; message: string }[];
};

export type BatchAnswer<T> = { accepted: T[]; refused: ItemRefusal[] };

/** Structurally equal to `changes`' `ExitIssue`. */
export type ReviewIssue = {
  source: "reviews";
  code: "open-finding" | "review-open" | "review-missing" | "review-stale";
  message: string;
  subject?: string;
};
