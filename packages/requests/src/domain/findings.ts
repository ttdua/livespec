import { domainError, type DomainError, type RequestKind } from "@livespec/contracts";
import type { FindingsReport, ReviewFinding } from "./request.ts";

/** Which review a gate kind is checked against; other kinds have none. */
export const gateReview = (kind: RequestKind): "spec" | "plan" | undefined =>
  kind === "define-gate" ? "spec" : kind === "plan-gate" ? "plan" : undefined;

export const openFindings = (report: FindingsReport): readonly ReviewFinding[] =>
  report.ran ? report.findings.filter((f) => f.open) : [];

/** `open-findings` for a Define or Plan gate whose review ran with open findings. */
export function gateFindingsRefusal(
  kind: RequestKind,
  report: FindingsReport,
): DomainError<"open-findings"> | undefined {
  if (gateReview(kind) === undefined) return undefined;
  const open = openFindings(report);
  return open.length === 0
    ? undefined
    : domainError("open-findings", "the review has open findings", { findings: open });
}
