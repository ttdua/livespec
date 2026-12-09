// Package-internal array; only the type is public (via values.ts).
export const CHECK_OUTCOMES = [
  "ok",
  "missing-variable",
  "start-failed",
  "timeout",
  "protocol-error",
] as const;
export type CheckOutcome = (typeof CHECK_OUTCOMES)[number];
