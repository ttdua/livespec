import type { UsageReports } from "@livespec/usage";

/** Dev-only wrapper counting `costs` and `workflow` calls, for the request-count proofs. */
export function countingReports(
  inner: UsageReports,
): UsageReports & { calls(): number; reset(): void } {
  let count = 0;
  return {
    costs(q) {
      count++;
      return inner.costs(q);
    },
    workflow(q) {
      count++;
      return inner.workflow(q);
    },
    calls: () => count,
    reset() {
      count = 0;
    },
  };
}
