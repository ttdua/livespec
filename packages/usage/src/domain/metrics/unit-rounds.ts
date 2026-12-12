import type { ModelTier, UnitId, UsageRecord } from "@livespec/contracts";
import { sumCosts, type CostSummary } from "../cost.ts";
import type { AttemptFact } from "../facts.ts";
import type { CostOf } from "./change-costs.ts";
import { byInstantThenId, groupBy, mean } from "./order.ts";

export type RoundKey = number | "after-last-attempt";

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
};

type UnitRecord = UsageRecord & { unitId: UnitId };
type Builder = { modelId: string; tier: ModelTier | null } | null;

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
  return first === undefined ? null : { modelId: first.modelId, tier: first.tier ?? null };
}

type RoundStats = { green?: boolean; maxRound: number; builder: Builder };

function rates(stats: readonly RoundStats[]) {
  const firsts = stats.filter((s) => s.green !== undefined);
  const out: { firstAttemptGreenRate?: number; roundsPerUnit?: number } = {};
  const greenRate = mean(firsts.map((s) => (s.green === true ? 1 : 0)));
  const rounds = mean(stats.map((s) => s.maxRound));
  if (greenRate !== undefined) out.firstAttemptGreenRate = greenRate;
  if (rounds !== undefined) out.roundsPerUnit = rounds;
  return out;
}

export function unitMetrics(input: {
  records: readonly UsageRecord[];
  attempts: readonly AttemptFact[];
  unitAttempts: readonly AttemptFact[];
  costOf: CostOf;
}): UnitMetrics {
  const unitRecords = input.records.filter(hasUnit);
  const attemptsByUnit = groupBy(input.unitAttempts, (a) => a.unitId);
  const recordsByUnit = groupBy(unitRecords, (r) => r.unitId);
  const windowByUnit = groupBy(input.attempts, (a) => a.unitId);

  const stats = [...windowByUnit].map(([unitId, window]): RoundStats => {
    const round1 = window.find((a) => a.round === 1);
    const builderRound = round1 !== undefined ? 1 : Math.min(...window.map((a) => a.round));
    return {
      ...(round1 === undefined ? {} : { green: round1.outcome === "green" }),
      maxRound: Math.max(...window.map((a) => a.round)),
      builder: builderOf(
        recordsByUnit.get(unitId) ?? [],
        attemptsByUnit.get(unitId) ?? [],
        builderRound,
      ),
    };
  });

  const byBuilder = [
    ...groupBy(stats, (s) => `${s.builder?.modelId ?? ""}\u0000${s.builder?.tier ?? ""}`).values(),
  ].map((ss) => ({
    modelId: ss[0]?.builder?.modelId ?? null,
    tier: ss[0]?.builder?.tier ?? null,
    ...rates(ss),
  }));

  return {
    costPerUnit: [...recordsByUnit].map(([unitId, rs]) => ({
      unitId,
      cost: sumCosts(rs.map(input.costOf)),
    })),
    costPerRound: costPerRound(unitRecords, attemptsByUnit, input.costOf),
    ...rates(stats),
    byBuilder,
  };
}
