import type { PhaseKind } from "@livespec/contracts";
import { checksVerdict, type ChecksVerdict } from "./merge-checks.ts";
import type { ShippedPull, Shipment } from "./shipment.ts";

/** Why a change that is being shipped waits or is blocked. */
export type ShipReason = Readonly<{ code: "external-wait" | "system-problem"; detail: string }>;

const CHECKS_DETAIL: Readonly<Record<ChecksVerdict, (pr: string) => string>> = {
  ready: (pr) => `${pr} ready to merge`,
  "checks-pending": (pr) => `CI running on ${pr}`,
  "checks-failed": (pr) => `Checks failed on ${pr}`,
  "no-checks": (pr) => `${pr} has no checks`,
};

const nameOf = (pull: ShippedPull): string => `PR #${pull.number}`;

function openDetail(pull: ShippedPull, now: Date): string {
  return pull.state === "closed"
    ? `${nameOf(pull)} needs a new Ship gate`
    : CHECKS_DETAIL[checksVerdict(pull, now)](nameOf(pull));
}

/** What the shipment waits for at `now`; empty when it waits for nothing outside. */
function awaited(s: Shipment, now: Date): readonly string[] {
  if (s.stage === "publishing") return ["Opening the pull request"];
  if (s.stage === "open") return [openDetail(s.pull, now)];
  if (s.stage === "merging") return [`Merging ${nameOf(s.pull)}`];
  if (s.stage === "landing") return [`Recording the merge of ${nameOf(s.pull)}`];
  return [];
}

function problems(s: Shipment): readonly string[] {
  if (s.problem !== undefined) return [s.problem.message];
  return s.pull?.state === "closed" ? [`${nameOf(s.pull)} was closed on the forge`] : [];
}

/**
 * The status reasons `s` gives its change at `now`. `phaseKind` is the kind of the change's current
 * phase; outside `ship` only an `unrecorded` shipment gives one.
 */
export function reasonsOf(
  s: Shipment,
  phaseKind: PhaseKind | undefined,
  now: Date,
): readonly ShipReason[] {
  if (s.stage === "merged" || s.stage === "abandoned") return [];
  if (phaseKind !== "ship" && s.stage !== "unrecorded") return [];
  return [
    ...awaited(s, now).map((detail) => ({ code: "external-wait", detail }) as const),
    ...problems(s).map((detail) => ({ code: "system-problem", detail }) as const),
  ];
}
