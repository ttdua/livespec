import {
  domainError,
  type ChangeId,
  type DomainError,
  type RequestKind,
} from "@livespec/contracts";
import {
  isGateKind,
  type FindingsReport,
  type RequestOrigin,
  type RequestSubject,
  type ReviewFinding,
} from "./request.ts";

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

type GateLike = Readonly<{
  kind: RequestKind;
  subject: RequestSubject;
  origin: RequestOrigin;
}>;

/** Where a gate of a change sits: its change, phase and iteration; `undefined` for anything else. */
export function gateOrigin(
  r: GateLike,
): Readonly<{ changeId: ChangeId; phaseId: string; iteration: number }> | undefined {
  const { phaseId, iteration } = r.origin;
  if (
    !isGateKind(r.kind) ||
    r.subject.kind !== "change" ||
    phaseId === undefined ||
    iteration === undefined
  ) {
    return undefined;
  }
  return { changeId: r.subject.changeId, phaseId, iteration };
}

export type GateReviewQuery = Readonly<{
  changeId: ChangeId;
  phaseId: string;
  iteration: number;
  review: "spec" | "plan";
}>;

/** The `ofPhase` query of a Define or Plan gate; `undefined` for other requests. */
export function gateReviewQuery(r: GateLike): GateReviewQuery | undefined {
  const review = gateReview(r.kind);
  const origin = gateOrigin(r);
  return review === undefined || origin === undefined ? undefined : { ...origin, review };
}
