import { expect, test } from "bun:test";
import type { WorkflowMetrics } from "@livespec/usage";
import { metricGroups } from "../../../apps/web/src/lib/features/usage/domain/metric-groups.ts";

const empty: WorkflowMetrics = {
  costPerChange: [],
  costPerPhase: [],
  costPerMergedChange: "none",
  units: {
    costPerUnit: [],
    costPerRound: [],
    byBuilder: [],
    byBuilderEffort: [],
    byBuilderTier: [],
  },
  stuckCount: 0,
  findingsPerPersona: [],
  decider: [],
  cache: { byRole: [], byModel: [] },
  tierMix: { actual: {} },
  timePerPhaseMs: [],
  waiting: { answeredMs: 0, answered: 0, open: [] },
};

test("an empty window shows the six groups and every metric reads No data", () => {
  const groups = metricGroups(empty);
  expect(groups.map((g) => g.title)).toEqual([
    "Cost",
    "Units",
    "Reviews and decider",
    "Cache",
    "Tier mix",
    "Time",
  ]);
  for (const row of groups.flatMap((g) => g.rows)) expect(row.value).toBe("No data");
});

test("no merged change reads No data; merged cost is shown", () => {
  const cost = (m: WorkflowMetrics) => metricGroups(m)[0]?.rows[0];
  expect(cost(empty)).toEqual({ label: "Cost per merged change", value: "No data" });
  expect(cost({ ...empty, costPerMergedChange: { status: "priced", nanoUsd: 3e9 } })?.value).toBe(
    "$3.00",
  );
});

test("a stuck count of zero reads 0 once any other group has data", () => {
  const withCache = {
    ...empty,
    cache: { byRole: [{ role: "implementer" as const }], byModel: [] },
  };
  expect(metricGroups(withCache)[2]?.rows[0]).toEqual({ label: "Stuck units", value: "0" });
});

test("a stuck count shows once there is data", () => {
  const rows = metricGroups({ ...empty, stuckCount: 2 })[2]?.rows;
  expect(rows?.[0]).toEqual({ label: "Stuck units", value: "2" });
});

test("Waiting for you counts every closed request, answered or not", () => {
  const rows = metricGroups({
    ...empty,
    waiting: { answeredMs: 20 * 60_000, answered: 2, open: [] },
  })[5]?.rows;
  expect(rows?.at(-1)).toEqual({ label: "Waiting for you", value: "2 closed in 20 min, 0 open" });
});
