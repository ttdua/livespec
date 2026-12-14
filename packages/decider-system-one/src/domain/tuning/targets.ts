import {
  domainError,
  err,
  ok,
  PROJECT_MODES,
  type DomainError,
  type Result,
} from "@livespec/contracts";
import { MODE_TARGETS } from "@livespec/decider";
import type { TargetDraft } from "./types.ts";

export type TargetIssue = { readonly path: string; readonly message: string };

const EFFORT_MIX = { low: 10, medium: 30, high: 40, xhigh: 20 } as const;

/** Seed mixes: effort 10/30/40/20 everywhere, tier from the rules' mode targets. */
export const TARGET_SEED: readonly TargetDraft[] = PROJECT_MODES.flatMap((mode) => {
  const t = MODE_TARGETS[mode];
  return [
    { mode, kind: "effort", shares: EFFORT_MIX },
    {
      mode,
      kind: "tier",
      shares: { basic: t.basic, broad: t.broad, deep: t.deep, frontier: t.frontierCap },
    },
  ] satisfies TargetDraft[];
});

function shareIssues(draft: TargetDraft): TargetIssue[] {
  const shares: Readonly<Record<string, number>> = draft.shares;
  const minimum = (field: string): number =>
    draft.kind === "effort" ? 1 : field === "broad" ? 1 : 0;
  const maximum = draft.kind === "effort" ? 97 : 100;
  const issues = Object.entries(shares).flatMap(([field, value]): TargetIssue[] =>
    Number.isInteger(value) && value >= minimum(field) && value <= maximum
      ? []
      : [
          {
            path: `shares.${field}`,
            message: `must be an integer from ${minimum(field)} to ${maximum}`,
          },
        ],
  );
  const total = Object.values(shares).reduce((sum, v) => sum + v, 0);
  if (issues.length === 0 && total !== 100) {
    issues.push({ path: "shares", message: `must sum to 100, got ${total}` });
  }
  return issues;
}

export function validateTargets(
  draft: TargetDraft,
): Result<TargetDraft, DomainError<"invalid-targets">> {
  const issues = shareIssues(draft);
  if (issues.length === 0) return ok(draft);
  const summary = issues.map((i) => `${i.path} ${i.message}`).join("; ");
  return err(domainError("invalid-targets", `invalid targets: ${summary}`, { issues }));
}
