import type { DecisionFact, RequestFact, ReviewFact } from "../facts.ts";
import { groupBy, mean } from "./order.ts";

export type DeciderMetric = {
  decision: DecisionFact["decision"];
  answersByEntry: Readonly<Record<string, number>>;
  fallbacks: number;
  failuresByEntry: Readonly<Record<string, number>>;
};

export type ReviewDeciderMetrics = {
  stuckCount: number;
  findingsPerReview?: number;
  findingsPerPersona: readonly { persona: string | null; findingsPerReview: number }[];
  decider: readonly DeciderMetric[];
};

const FALLBACK_ENTRY = "rules";

const bump = (counts: Record<string, number>, key: string) => {
  counts[key] = (counts[key] ?? 0) + 1;
};

function decide(decision: DecisionFact["decision"], facts: readonly DecisionFact[]): DeciderMetric {
  const answersByEntry: Record<string, number> = {};
  const failuresByEntry: Record<string, number> = {};
  let fallbacks = 0;
  for (const d of facts) {
    if (d.entry === FALLBACK_ENTRY) fallbacks += 1;
    else bump(answersByEntry, d.entry);
    for (const failed of d.failedEntries) bump(failuresByEntry, failed);
  }
  return { decision, answersByEntry, fallbacks, failuresByEntry };
}

export function reviewsAndDecider(facts: {
  requests: readonly RequestFact[];
  reviews: readonly ReviewFact[];
  decisions: readonly DecisionFact[];
}): ReviewDeciderMetrics {
  const findings = (rs: readonly ReviewFact[]) => rs.map((r) => r.findings);
  const overall = mean(findings(facts.reviews));
  return {
    stuckCount: facts.requests.filter((r) => r.kind === "stuck").length,
    ...(overall === undefined ? {} : { findingsPerReview: overall }),
    findingsPerPersona: [...groupBy(facts.reviews, (r) => r.persona ?? null)].map(
      ([persona, rs]) => ({ persona, findingsPerReview: mean(findings(rs)) ?? 0 }),
    ),
    decider: [...groupBy(facts.decisions, (d) => d.decision)].map(([decision, ds]) =>
      decide(decision, ds),
    ),
  };
}
