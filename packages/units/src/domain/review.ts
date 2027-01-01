import type { CapabilityTag } from "@livespec/contracts";
import { sizeIssues, type PlanLimitFacts } from "./checks.ts";
import type { SpecFacts } from "./facts.ts";
import type { Unit } from "./unit.ts";

/** One reason why a plan needs the user. */
export type PlanReason = {
  readonly code: "too-many-units" | "too-many-capabilities" | "security" | "data";
  readonly message: string;
  /** Names of the units concerned; empty for a size limit. */
  readonly units: readonly string[];
};

export type PlanReasonFacts = {
  readonly checks: readonly string[];
  readonly units: readonly Unit[];
  readonly spec: SpecFacts;
  readonly limits: PlanLimitFacts;
  readonly gateApproved: boolean;
};

const TAG_REASONS = [
  { code: "security", tag: "security-review", says: "concerns security" },
  { code: "data", tag: "data", says: "changes data" },
] as const satisfies readonly { code: PlanReason["code"]; tag: CapabilityTag; says: string }[];

function sizeReasons(f: PlanReasonFacts): PlanReason[] {
  if (f.gateApproved || !f.checks.includes("size-limits")) return [];
  return sizeIssues(f.units, f.spec, f.limits).flatMap(({ code, message }) =>
    code === "too-many-units" || code === "too-many-capabilities"
      ? [{ code, message, units: [] }]
      : [],
  );
}

/** Exceeded size limits, then the units not dropped that concern security or change data. */
export function planReasons(f: PlanReasonFacts): readonly PlanReason[] {
  const tagged = TAG_REASONS.flatMap(({ code, tag, says }): PlanReason[] => {
    const units = f.units
      .filter((u) => !u.dropped && u.classification.tags.includes(tag))
      .map((u) => u.name);
    return units.length === 0 ? [] : [{ code, units, message: `${units.join(", ")} ${says}` }];
  });
  return [...sizeReasons(f), ...tagged];
}
