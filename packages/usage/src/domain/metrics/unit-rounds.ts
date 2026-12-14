import type { Effort, ModelTier, UnitId, UsageRecord } from "@livespec/contracts";
import { sumCosts, type CostSummary } from "../cost.ts";
import type { AttemptFact, ReviewFact } from "../facts.ts";
import { meanCost, type CostOf } from "./change-costs.ts";
import { byInstantThenId, groupBy, mean } from "./order.ts";

export type RoundKey = number | "after-last-attempt";

/** Rates and cost of the round-1 units whose round-1 builder has one effort or tier (`key` null: none). */
export type BuilderGroup<K> = {
  key: K | null;
  units: number;
  firstAttemptGreenRate?: number;
  roundsPerUnit?: number;
  findingsPerUnitReview?: number;
  meanCostPerUnit: CostSummary | "none";
};

export type UnitMetrics = {
  costPerUnit: readonly { unitId: UnitId; cost: CostSummary }[];
  costPerRound: readonly { unitId: UnitId; round: RoundKey; cost: CostSummary }[];
  firstAttemptGreenRate?: number;
  roundsPerUnit?: number;
  byBuilder: readonly {
    modelId: string | null;
    tier: ModelTier | null;
    firstAttemptGreenRate?: number;
    roundsPerUnit?: number;
  }[];
  byBuilderEffort: readonly BuilderGroup<Effort>[];
  byBuilderTier: readonly BuilderGroup<ModelTier>[];
};

type UnitRecord = UsageRecord & { unitId: UnitId };
type Builder = { modelId: string; tier: ModelTier | null; effort: Effort | null } | null;

const hasUnit = (r: UsageRecord): r is UnitRecord => r.unitId !== undefined;
const isBuilder = (r: UsageRecord) => r.role === "implementer" || r.role === "main";

/** Round of a record: 1 + attempts finished strictly before it; `after-last-attempt` past the last one. */
function roundOf(r: UsageRecord, attempts: readonly AttemptFact[]): RoundKey {
  const finished = attempts.filter((a) => a.at.getTime() < r.at.getTime()).length;
  const last = attempts.reduce((m, a) => Math.max(m, a.at.getTime()), -Infinity);
  return attempts.length > 0 && r.at.getTime() > last ? "after-last-attempt" : 1 + finished;
}

function costPerRound(
  records: readonly UnitRecord[],
  unitAttempts: ReadonlyMap<UnitId, AttemptFact[]>,
  costOf: CostOf,
): UnitMetrics["costPerRound"] {
  const rows = groupBy(
    records,
    (r) => `${r.unitId}\u0000${roundOf(r, unitAttempts.get(r.unitId) ?? [])}`,
  );
  return [...rows.values()].flatMap((rs) => {
    const [first] = rs;
    if (first === undefined) return [];
    return {
      unitId: first.unitId,
      round: roundOf(first, unitAttempts.get(first.unitId) ?? []),
      cost: sumCosts(rs.map(costOf)),
    };
  });
}

function builderOf(
  records: readonly UnitRecord[],
  unitAttempts: readonly AttemptFact[],
  round: number,
): Builder {
  const first = records
    .filter((r) => isBuilder(r) && roundOf(r, unitAttempts) === round)
    .toSorted(byInstantThenId)[0];
  return first === undefined
    ? null
    : { modelId: first.modelId, tier: first.tier ?? null, effort: first.effort ?? null };
}

type UnitStats = {
  unitId: UnitId;
  green?: boolean;
  maxRound: number;
  builder: Builder;
  records: readonly UnitRecord[];
};

function rates(stats: readonly UnitStats[]) {
  const firsts = stats.filter((s) => s.green !== undefined);
  const out: { firstAttemptGreenRate?: number; roundsPerUnit?: number } = {};
  const greenRate = mean(firsts.map((s) => (s.green === true ? 1 : 0)));
  const rounds = mean(stats.map((s) => s.maxRound));
  if (greenRate !== undefined) out.firstAttemptGreenRate = greenRate;
  if (rounds !== undefined) out.roundsPerUnit = rounds;
  return out;
}

/** Groups round-1 units by `keyOf`; `roundOne` holds only units with a round-1 attempt in the window. */
function groupsBy<K extends string>(
  roundOne: readonly UnitStats[],
  keyOf: (s: UnitStats) => K | null,
  reviews: readonly ReviewFact[],
  costOf: CostOf,
): BuilderGroup<K>[] {
  return [...groupBy(roundOne, keyOf)]
    .map(([key, ss]): BuilderGroup<K> => {
      const unitIds = new Set(ss.map((s) => s.unitId));
      const findings = mean(
        reviews
          .filter((r) => r.unitId !== undefined && unitIds.has(r.unitId))
          .map((r) => r.findings),
      );
      const records = ss.flatMap((s) => s.records);
      return {
        key,
        units: ss.length,
        ...rates(ss),
        ...(findings === undefined ? {} : { findingsPerUnitReview: findings }),
        meanCostPerUnit:
          records.length === 0 ? "none" : meanCost(sumCosts(records.map(costOf)), ss.length),
      };
    })
    .toSorted((a, b) => (a.key ?? "").localeCompare(b.key ?? ""));
}

export function unitMetrics(input: {
  records: readonly UsageRecord[];
  attempts: readonly AttemptFact[];
  unitAttempts: readonly AttemptFact[];
  reviews: readonly ReviewFact[];
  costOf: CostOf;
}): UnitMetrics {
  const unitRecords = input.records.filter(hasUnit);
  const attemptsByUnit = groupBy(input.unitAttempts, (a) => a.unitId);
  const recordsByUnit = groupBy(unitRecords, (r) => r.unitId);
  const windowByUnit = groupBy(input.attempts, (a) => a.unitId);

  const stats = [...windowByUnit].map(([unitId, window]): UnitStats => {
    const round1 = window.find((a) => a.round === 1);
    const builderRound = round1 !== undefined ? 1 : Math.min(...window.map((a) => a.round));
    const records = recordsByUnit.get(unitId) ?? [];
    return {
      unitId,
      ...(round1 === undefined ? {} : { green: round1.outcome === "green" }),
      maxRound: Math.max(...window.map((a) => a.round)),
      builder: builderOf(records, attemptsByUnit.get(unitId) ?? [], builderRound),
      records,
    };
  });

  const byBuilder = [
    ...groupBy(stats, (s) => `${s.builder?.modelId ?? ""}\u0000${s.builder?.tier ?? ""}`).values(),
  ].map((ss) => ({
    modelId: ss[0]?.builder?.modelId ?? null,
    tier: ss[0]?.builder?.tier ?? null,
    ...rates(ss),
  }));

  const roundOne = stats.filter((s) => s.green !== undefined);

  return {
    costPerUnit: [...recordsByUnit].map(([unitId, rs]) => ({
      unitId,
      cost: sumCosts(rs.map(input.costOf)),
    })),
    costPerRound: costPerRound(unitRecords, attemptsByUnit, input.costOf),
    ...rates(stats),
    byBuilder,
    byBuilderEffort: groupsBy(
      roundOne,
      (s) => s.builder?.effort ?? null,
      input.reviews,
      input.costOf,
    ),
    byBuilderTier: groupsBy(roundOne, (s) => s.builder?.tier ?? null, input.reviews, input.costOf),
  };
}
