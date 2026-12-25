import type { CheckRun, CheckSummary, PullRequest } from "@livespec/contracts";
import type { ShippedPull } from "./shipment.ts";

/**
 * `pr` as it is stored, seen at `now`. The checks and the push time of `previous` are kept while
 * it is the same pull request at the same head.
 */
export function shippedPull(
  pr: PullRequest,
  previous: ShippedPull | undefined,
  now: Date,
): ShippedPull {
  const same = previous?.number === pr.number && previous.headSha === pr.headSha;
  return {
    number: pr.number,
    url: pr.url,
    headSha: pr.headSha,
    base: pr.base,
    state: pr.state,
    checks: same ? previous.checks : [],
    pushedAt: same ? previous.pushedAt : now,
  };
}

/** The summary state over all checks: failure, then pending, then success. */
export function checkState(checks: readonly CheckRun[]): CheckSummary["state"] {
  if (checks.length === 0) return "none";
  if (checks.some((c) => c.state === "failure")) return "failure";
  return checks.some((c) => c.state === "pending") ? "pending" : "success";
}

const checkKeys = (checks: readonly CheckRun[]): string =>
  JSON.stringify(
    checks
      .map((c) => JSON.stringify([c.name, c.state, c.url ?? null, c.required ?? false]))
      .toSorted(),
  );

/** Whether number, state, head and checks are equal; the order of the checks does not count. */
export function samePull(a: ShippedPull, b: ShippedPull): boolean {
  return (
    a.number === b.number &&
    a.state === b.state &&
    a.headSha === b.headSha &&
    checkKeys(a.checks) === checkKeys(b.checks)
  );
}
