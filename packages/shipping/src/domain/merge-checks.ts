import type { ShippedPull } from "./shipment.ts";

/** How long after the last push a pull request without checks still counts as pending. */
export const NO_CHECKS_AFTER_MS = 120_000;

export type ChecksVerdict = "ready" | "checks-failed" | "checks-pending" | "no-checks";

/**
 * Whether the checks of `pull` allow a merge at `now`. When a check is marked required, only
 * reports under a required name decide; otherwise every check does.
 */
export function checksVerdict(pull: ShippedPull, now: Date): ChecksVerdict {
  if (pull.checks.length === 0) {
    const waited = now.getTime() - pull.pushedAt.getTime();
    return waited < NO_CHECKS_AFTER_MS ? "checks-pending" : "no-checks";
  }
  const required = new Set(pull.checks.filter((c) => c.required === true).map((c) => c.name));
  const deciding =
    required.size === 0 ? pull.checks : pull.checks.filter((c) => required.has(c.name));
  if (deciding.some((c) => c.state === "failure")) return "checks-failed";
  return deciding.some((c) => c.state === "pending") ? "checks-pending" : "ready";
}
