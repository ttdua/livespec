import { ok } from "@livespec/contracts";
import type { LoopFinding, LoopReviews, LoopRound } from "@livespec/fix-loop";
import type { Finding, FindingView, ReviewsService, Round } from "@livespec/reviews";

type Reviews = Pick<ReviewsService, "listFindings" | "openRound" | "cancelRound">;

function locationText({ location }: Finding): string {
  if (location.kind === "reference") return location.ref;
  return location.line === undefined ? location.path : `${location.path}:${location.line}`;
}

/** The finding with its verdicts oldest first; a listed finding has them latest first. */
const loopFindingOf = (f: FindingView): LoopFinding => ({
  id: f.id,
  title: f.title,
  severity: f.severity,
  location: locationText(f),
  evidence: f.evidence,
  fix: f.fix,
  ...(f.route.kind === "reopen-unit" ? { unitId: f.route.unitId } : {}),
  open: f.disposition === undefined,
  ...(f.disposition ? { disposition: `${f.disposition.kind}: ${f.disposition.reason}` } : {}),
  verdicts: f.verdicts.toReversed().map(({ sessionId, verdict }) => ({ sessionId, verdict })),
});

const loopRoundOf = (round: Round, findings: readonly FindingView[]): LoopRound => ({
  id: round.id,
  phaseId: round.phaseId,
  subject: round.subject,
  ...(round.persona === undefined ? {} : { persona: round.persona }),
  number: round.number,
  reviewerSession: round.reviewerSession,
  headSha: round.headSha,
  state: round.state,
  findings: findings.map(loopFindingOf),
});

/** Review rounds and findings of the reviews service. */
export function loopReviewsOf(reviews: () => Reviews): LoopReviews {
  return {
    ofChange: async (id) =>
      (await reviews().listFindings(id)).map((round) => loopRoundOf(round, round.findings)),
    openRound: async (r) => {
      const opened = await reviews().openRound(r);
      return opened.ok ? ok(loopRoundOf(opened.value, [])) : opened;
    },
    cancelRound: async (id, reason) => {
      await reviews().cancelRound(id, reason);
    },
  };
}
