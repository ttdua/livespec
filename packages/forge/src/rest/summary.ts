import type { CheckRun, CheckSummary } from "@livespec/contracts";

/** `none` without checks, else `failure` > `pending` > `success`. */
export function summarise(checks: readonly CheckRun[]): CheckSummary {
  const state =
    checks.length === 0
      ? "none"
      : checks.some((c) => c.state === "failure")
        ? "failure"
        : checks.some((c) => c.state === "pending")
          ? "pending"
          : "success";
  return { state, checks };
}
