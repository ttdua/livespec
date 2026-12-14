import { domainError, err, ok } from "@livespec/contracts";
import type { QualityReport, QualitySignals } from "@livespec/decider-system-one/server";
import type { UsageReports, WorkflowMetrics } from "@livespec/usage";

type Group<K> = Omit<WorkflowMetrics["units"]["byBuilderEffort"][number], "key"> & {
  key: K | null;
};

/** Maps a usage group to a quality group; only a priced or partial mean cost carries a value. */
function groupOf<K>(g: Group<K>) {
  const cost = g.meanCostPerUnit;
  return {
    key: g.key,
    units: g.units,
    ...(g.firstAttemptGreenRate === undefined
      ? {}
      : { firstAttemptGreenRate: g.firstAttemptGreenRate }),
    ...(g.roundsPerUnit === undefined ? {} : { roundsPerUnit: g.roundsPerUnit }),
    ...(g.findingsPerUnitReview === undefined
      ? {}
      : { findingsPerUnitReview: g.findingsPerUnitReview }),
    ...(cost === "none" || cost.status === "unpriced" ? {} : { meanCostNanoUsd: cost.nanoUsd }),
  };
}

function reportOf(m: WorkflowMetrics): QualityReport {
  return {
    byEffort: m.units.byBuilderEffort.map((g) => groupOf(g)),
    byTier: m.units.byBuilderTier.map((g) => groupOf(g)),
    stuckCount: m.stuckCount,
    cacheLossesByModel: m.cache.byModel.map((c) => ({
      modelId: c.modelId,
      losses: c.lossesAfterEffortChange,
    })),
  };
}

/** `QualitySignals` over the usage reports: workflow metrics of all projects for the span. */
export function qualitySignalsOf(reports: UsageReports): QualitySignals {
  return {
    async builderQuality(span) {
      const result = await reports.workflow({ from: span.from, to: span.to });
      return result.ok
        ? ok(reportOf(result.value))
        : err(domainError("unavailable", "quality signals unavailable"));
    },
  };
}
