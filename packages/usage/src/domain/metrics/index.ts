import type { ChangeId, PhaseKind, RequestId, UsageRecord } from "@livespec/contracts";
import type { CostSummary, RecordCost } from "../cost.ts";
import type { AttemptFact, DecisionFact, WorkflowFacts } from "../facts.ts";
import { cacheMetrics } from "./cache.ts";
import { costPerChange, costPerMergedChange, costPerPhase } from "./change-costs.ts";
import { reviewsAndDecider } from "./reviews-decider.ts";
import { tierMix, type TierShares } from "./tier-mix.ts";
import { timeMetrics } from "./time.ts";
import { unitMetrics, type UnitMetrics } from "./unit-rounds.ts";

export type { TierShares } from "./tier-mix.ts";

export type WorkflowMetrics = {
  costPerChange: readonly { changeId: ChangeId; cost: CostSummary }[];
  costPerPhase: readonly { phaseKind: PhaseKind | null; cost: CostSummary }[];
  costPerMergedChange: CostSummary | "none";
  units: UnitMetrics;
  stuckCount: number;
  findingsPerReview?: number;
  findingsPerPersona: readonly { persona: string | null; findingsPerReview: number }[];
  decider: readonly {
    decision: DecisionFact["decision"];
    answersByEntry: Readonly<Record<string, number>>;
    fallbacks: number;
    failuresByEntry: Readonly<Record<string, number>>;
  }[];
  cache: {
    byRole: readonly { role: UsageRecord["role"]; hitRate?: number }[];
    byModel: readonly { modelId: string; hitRate?: number; lossesAfterEffortChange: number }[];
  };
  tierMix: { actual: TierShares; target?: TierShares };
  timePerPhaseMs: readonly { phaseKind: PhaseKind; ms: number }[];
  waiting: {
    /** Total waiting of every request whose waiting ended: answered, withdrawn, or a Shaping
     * review with changes requested. */
    answeredMs: number;
    /** How many requests `answeredMs` covers. */
    answered: number;
    open: readonly { requestId: RequestId; ageMs: number }[];
  };
};

export type WorkflowMetricsInput = {
  records: readonly UsageRecord[];
  mergedChangeRecords: readonly UsageRecord[];
  /** Window facts: rates, rounds per unit, builder rates. */
  facts: WorkflowFacts;
  /** All retained attempts of the window records' units: round attribution only. */
  unitAttempts: readonly AttemptFact[];
  costOf: (r: UsageRecord) => RecordCost;
  targetMix?: TierShares;
  now: Date;
};

const mergedIds = (facts: WorkflowFacts): ReadonlySet<ChangeId> =>
  new Set(facts.changes.filter((c) => c.kind === "merged").map((c) => c.changeId));

export function computeWorkflowMetrics(input: WorkflowMetricsInput): WorkflowMetrics {
  const { records, facts, costOf, now } = input;
  const review = reviewsAndDecider(facts);
  const time = timeMetrics({ changes: facts.changes, requests: facts.requests, now });
  return {
    costPerChange: costPerChange(records, costOf),
    costPerPhase: costPerPhase(records, costOf),
    costPerMergedChange: costPerMergedChange(input.mergedChangeRecords, mergedIds(facts), costOf),
    units: unitMetrics({
      records,
      attempts: facts.attempts,
      unitAttempts: input.unitAttempts,
      reviews: facts.reviews,
      costOf,
    }),
    stuckCount: review.stuckCount,
    ...(review.findingsPerReview === undefined
      ? {}
      : { findingsPerReview: review.findingsPerReview }),
    findingsPerPersona: review.findingsPerPersona,
    decider: review.decider,
    cache: cacheMetrics(records),
    tierMix: tierMix(records, input.targetMix),
    ...time,
  };
}
