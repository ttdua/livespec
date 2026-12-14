import type { CostSummary, WorkflowMetrics } from "@livespec/usage";
import { formatMetricCost, formatRate } from "./format.ts";

export type MetricRow = { label: string; value: string };
export type MetricGroup = { title: string; rows: MetricRow[] };

const NO_DATA = "No data";
const NONE = "None";
const MS_PER_MINUTE = 60_000;

const cost = (c: CostSummary | "none"): string => {
  const { amount, unpriced } = formatMetricCost(c);
  return unpriced === undefined ? amount : `${amount} ${unpriced}`;
};

const number = (n: number | undefined): string =>
  n === undefined ? NO_DATA : (Math.round(n * 100) / 100).toString();

const minutes = (ms: number): string => `${Math.round(ms / MS_PER_MINUTE)} min`;

/** One row per entry, or a single "No data" row when the list is empty. */
function listRows<T>(label: string, items: readonly T[], row: (item: T) => MetricRow): MetricRow[] {
  return items.length === 0 ? [{ label, value: NO_DATA }] : items.map(row);
}

const costGroup = (m: WorkflowMetrics): MetricGroup => ({
  title: "Cost",
  rows: [
    { label: "Cost per merged change", value: cost(m.costPerMergedChange) },
    ...listRows("Cost per change", m.costPerChange, (c) => ({
      label: `Change ${c.changeId}`,
      value: cost(c.cost),
    })),
    ...listRows("Cost per phase", m.costPerPhase, (p) => ({
      label: `Phase ${p.phaseKind ?? NONE}`,
      value: cost(p.cost),
    })),
  ],
});

const unitsGroup = (m: WorkflowMetrics): MetricGroup => ({
  title: "Units",
  rows: [
    { label: "First attempt green rate", value: formatRate(m.units.firstAttemptGreenRate) },
    { label: "Rounds per unit", value: number(m.units.roundsPerUnit) },
    ...listRows("Cost per unit", m.units.costPerUnit, (u) => ({
      label: `Unit ${u.unitId}`,
      value: cost(u.cost),
    })),
    ...m.units.byBuilder.map((b) => ({
      label: `Builder ${b.modelId ?? NONE} (${b.tier ?? NONE})`,
      value: `${formatRate(b.firstAttemptGreenRate)} green, ${number(b.roundsPerUnit)} rounds`,
    })),
  ],
});

/** Counts carry no "no data" of their own: a window without any usage record or workflow fact has none. */
const hasWindowData = (m: WorkflowMetrics): boolean =>
  m.stuckCount > 0 ||
  m.findingsPerReview !== undefined ||
  m.findingsPerPersona.length > 0 ||
  m.decider.length > 0 ||
  m.costPerPhase.length > 0 ||
  m.costPerChange.length > 0 ||
  m.costPerMergedChange !== "none" ||
  m.units.costPerUnit.length > 0 ||
  m.units.costPerRound.length > 0 ||
  m.units.byBuilder.length > 0 ||
  m.cache.byRole.length > 0 ||
  m.cache.byModel.length > 0 ||
  Object.keys(m.tierMix.actual).length > 0 ||
  m.timePerPhaseMs.length > 0 ||
  m.waiting.answered > 0 ||
  m.waiting.open.length > 0;

const reviewsGroup = (m: WorkflowMetrics): MetricGroup => ({
  title: "Reviews and decider",
  rows: [
    { label: "Stuck units", value: hasWindowData(m) ? String(m.stuckCount) : NO_DATA },
    { label: "Findings per review", value: number(m.findingsPerReview) },
    ...listRows("Findings per persona", m.findingsPerPersona, (p) => ({
      label: `Persona ${p.persona ?? NONE}`,
      value: number(p.findingsPerReview),
    })),
    ...listRows("Decider", m.decider, (d) => ({
      label: `Decider ${d.decision}`,
      value: `${
        Object.entries(d.answersByEntry)
          .map(([entry, n]) => `${entry} ${n}`)
          .join(", ") || NO_DATA
      }; ${d.fallbacks} fallbacks`,
    })),
  ],
});

const cacheGroup = (m: WorkflowMetrics): MetricGroup => ({
  title: "Cache",
  rows: [
    ...listRows("Cache hit rate by role", m.cache.byRole, (r) => ({
      label: `Role ${r.role}`,
      value: formatRate(r.hitRate),
    })),
    ...listRows("Cache hit rate by model", m.cache.byModel, (r) => ({
      label: `Model ${r.modelId}`,
      value: `${formatRate(r.hitRate)}, ${r.lossesAfterEffortChange} lost after effort change`,
    })),
  ],
});

const shares = (s: Readonly<Partial<Record<string, number>>> | undefined): string =>
  s === undefined
    ? NO_DATA
    : Object.entries(s)
        .map(([tier, share]) => `${tier} ${number(share)}`)
        .join(", ") || NO_DATA;

const tierGroup = (m: WorkflowMetrics): MetricGroup => ({
  title: "Tier mix",
  rows: [
    { label: "Actual", value: shares(m.tierMix.actual) },
    ...(m.tierMix.target === undefined
      ? []
      : [{ label: "Target", value: shares(m.tierMix.target) }]),
  ],
});

const timeGroup = (m: WorkflowMetrics): MetricGroup => ({
  title: "Time",
  rows: [
    ...listRows("Time per phase", m.timePerPhaseMs, (t) => ({
      label: `Phase ${t.phaseKind}`,
      value: minutes(t.ms),
    })),
    {
      label: "Waiting for you",
      value:
        m.waiting.answered === 0 && m.waiting.open.length === 0
          ? NO_DATA
          : `${m.waiting.answered} answered in ${minutes(m.waiting.answeredMs)}, ${m.waiting.open.length} open`,
    },
  ],
});

/** The six metric groups; a metric without data reads "No data". */
export function metricGroups(metrics: WorkflowMetrics): MetricGroup[] {
  return [
    costGroup(metrics),
    unitsGroup(metrics),
    reviewsGroup(metrics),
    cacheGroup(metrics),
    tierGroup(metrics),
    timeGroup(metrics),
  ];
}
