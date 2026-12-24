import type { LoopRound, LoopUnit } from "./facts.ts";
import type { ReviewSubject } from "./review-dispatch.ts";

export type ReviewRange = {
  readonly from: string;
  readonly to: string;
  /** The round this one re-reviews. */
  readonly previous?: LoopRound;
};

export type RangeQuestion = {
  readonly subject: ReviewSubject;
  readonly persona?: string;
  /** The phase of the new round; only its rounds can be re-reviewed. */
  readonly phaseId: string;
  /** The change's rounds in opening order. */
  readonly rounds: readonly LoopRound[];
  /** The commit the new round reviews. */
  readonly head: string;
  /** Merge base of the change branch and the integration branch. */
  readonly base: string;
  /** Required for a unit subject. */
  readonly unit?: LoopUnit;
};

/** The diff a new round reviews. Throws for a first review of a unit that was never built. */
export function reviewRange(i: RangeQuestion): ReviewRange {
  const previous = i.rounds.findLast(
    (r) =>
      r.state === "completed" &&
      r.phaseId === i.phaseId &&
      r.persona === i.persona &&
      sameSubject(r.subject, i.subject),
  );
  if (previous !== undefined) return { from: previous.headSha, to: i.head, previous };
  return i.subject.kind === "change" ? { from: i.base, to: i.head } : builtRange(i.subject, i.unit);
}

const sameSubject = (a: ReviewSubject, b: ReviewSubject): boolean =>
  a.kind === "change" ? b.kind === "change" : b.kind === "unit" && a.unitId === b.unitId;

function builtRange(
  subject: Extract<ReviewSubject, { kind: "unit" }>,
  unit: LoopUnit | undefined,
): ReviewRange {
  const start = unit?.receipts.find((r) => r.kind === "start");
  const finish = unit?.receipts.findLast((r) => r.kind === "finish");
  if (start === undefined || finish === undefined) {
    throw new Error(`unit ${subject.unitId} has no start and finish receipt`);
  }
  return { from: start.sha, to: finish.sha };
}
