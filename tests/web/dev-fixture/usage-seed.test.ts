import { afterAll, describe, expect, test } from "bun:test";
import { idOf, type ProjectId } from "@livespec/contracts";
import { setupUsage, type UsageTestbed } from "@livespec/usage/testing";
import {
  seedUsageScenario,
  type UsageSeedPorts,
} from "../../../apps/web/src/lib/features/dev-fixture/server/usage-seed.ts";

const DAY_MS = 24 * 60 * 60 * 1000;
const NANO = 1_000_000_000;

const beds: Awaited<ReturnType<typeof setupUsage>>[] = [];
afterAll(() => Promise.all(beds.map((b) => b.dispose())));
const bed = async () => {
  const t = await setupUsage();
  beds.push(t);
  return t;
};

const portsOf = (t: UsageTestbed): UsageSeedPorts => ({
  addProject: async (name) => idOf("project", `proj-${name.replace("/", "-")}`),
  createChange: async (_projectId, key) => idOf("change", key),
  usage: t.usage,
  prices: t.prices,
  settings: t.settings,
  emit: t.emit,
  clearUsage: async (ids: readonly ProjectId[]) => {
    await t.db.deleteFrom("usage_records").where("project_id", "in", ids).execute();
    await t.db.deleteFrom("usage_change_events").where("project_id", "in", ids).execute();
  },
  clock: t.clock,
});

const windowOf = (t: UsageTestbed, days: number) => ({
  from: new Date(t.clock.now().getTime() - days * DAY_MS),
  to: t.clock.now(),
});

describe("seedUsageScenario", () => {
  test("builds the D11 scenario", async () => {
    const t = await bed();
    const seeded = await seedUsageScenario(portsOf(t));
    const seven = await t.reports.costs({ ...windowOf(t, 7), groupBy: "day", timeZone: "UTC" });
    const thirty = await t.reports.costs({ ...windowOf(t, 30), groupBy: "day", timeZone: "UTC" });
    if (!seven.ok || !thirty.ok) throw new Error("costs failed");
    expect(seven.value.total.cost).toEqual({
      status: "partial",
      nanoUsd: 10 * NANO,
      unpricedRecords: 1,
    });
    expect(thirty.value.total.cost).toEqual({
      status: "partial",
      nanoUsd: 11 * NANO,
      unpricedRecords: 1,
    });

    const providers = await t.reports.costs({
      ...windowOf(t, 30),
      groupBy: "provider",
      timeZone: "UTC",
    });
    if (!providers.ok) throw new Error("costs failed");
    expect(
      providers.value.rows.map((r) => r.key).toSorted((a, b) => String(a).localeCompare(String(b))),
    ).toEqual(["fixture-a", "fixture-b", "fixture-c", "fixture-d"]);
    expect(providers.value.rows.find((r) => r.key === "fixture-c")?.cost.status).toBe("unpriced");

    const tiers = await t.reports.costs({ ...windowOf(t, 30), groupBy: "tier", timeZone: "UTC" });
    if (!tiers.ok) throw new Error("costs failed");
    expect(tiers.value.rows.some((r) => r.key === null)).toBe(true);

    const workflow = await t.reports.workflow(windowOf(t, 30));
    if (!workflow.ok) throw new Error("workflow failed");
    expect(workflow.value.costPerMergedChange).toEqual({ status: "priced", nanoUsd: 3 * NANO });

    const changeC = idOf("change", "fixture-c");
    const cWorkflow = await t.reports.workflow({ ...windowOf(t, 90), changeId: changeC });
    if (!cWorkflow.ok) throw new Error("workflow failed");
    expect(cWorkflow.value.costPerPhase).toEqual(
      expect.arrayContaining([
        { phaseKind: "plan", cost: { status: "priced", nanoUsd: NANO } },
        { phaseKind: "build", cost: { status: "priced", nanoUsd: 2 * NANO } },
      ]),
    );
    expect(cWorkflow.value.units.costPerUnit).toEqual([
      { unitId: idOf("unit", "fixture-u1"), cost: { status: "priced", nanoUsd: 2 * NANO } },
    ]);
    const cCosts = await t.reports.costs({
      ...windowOf(t, 90),
      changeId: changeC,
      groupBy: "change",
      timeZone: "UTC",
    });
    if (!cCosts.ok) throw new Error("costs failed");
    expect(cCosts.value.total.cacheHitRate).toBeCloseTo(0.7);

    const eCosts = await t.reports.costs({
      ...windowOf(t, 90),
      changeId: idOf("change", "fixture-e"),
      groupBy: "change",
      timeZone: "UTC",
    });
    if (!eCosts.ok) throw new Error("costs failed");
    expect(eCosts.value.total.records).toBe(0);

    expect((await t.prices.list()).aliases).toEqual([
      { from: "fixture-d/proxy", to: "fixture-a/m1" },
    ]);
    expect((await t.settings.get()).value.retentionDays).toBe(92);

    expect(seeded.targets.get("cost-c")?.changeId).toBe(changeC);
    expect(seeded.targets.get("cost-empty")?.changeId).toBe(idOf("change", "fixture-e"));
    const p1 = idOf("project", "proj-acme-demo");
    const rows = [...seeded.targets].filter(([id]) => id.startsWith("rc-rel"));
    expect(rows).toHaveLength(20);
    expect(rows.every(([, target]) => target.projectId === p1)).toBe(true);
    expect(seeded.projects.map((p) => p.name)).toEqual(["acme/demo", "acme/other", "acme/empty"]);
  });

  test("seeding twice gives the same totals", async () => {
    const t = await bed();
    const ports = portsOf(t);
    await seedUsageScenario(ports);
    await seedUsageScenario(ports);
    const costs = await t.reports.costs({ ...windowOf(t, 7), groupBy: "day", timeZone: "UTC" });
    if (!costs.ok) throw new Error("costs failed");
    expect(costs.value.total.cost).toEqual({
      status: "partial",
      nanoUsd: 10 * NANO,
      unpricedRecords: 1,
    });
  });

  test("{ days: 20 } gives 20 day rows of the first project", async () => {
    const t = await bed();
    await seedUsageScenario(portsOf(t), { days: 20 });
    const costs = await t.reports.costs({ ...windowOf(t, 30), groupBy: "day", timeZone: "UTC" });
    if (!costs.ok) throw new Error("costs failed");
    expect(costs.value.rows).toHaveLength(20);
  });

  test("seeding restores the exact fixture price state", async () => {
    const t = await bed();
    const ports = portsOf(t);
    await seedUsageScenario(ports);
    const rate = { input: 5, output: 5, cacheRead: 5, cacheWrite: 5 };
    await t.prices.setOverride({ modelId: "fixture-c/unpriced", rates: rate });
    await t.prices.setAlias({ from: "fixture-c/unpriced", to: "fixture-a/m1" });
    await t.prices.removeOverride("fixture-a/m1");
    await seedUsageScenario(ports);
    const listed = await t.prices.list();
    expect(listed.aliases).toEqual([{ from: "fixture-d/proxy", to: "fixture-a/m1" }]);
    expect(listed.overrides.map((o) => o.modelId).toSorted((a, b) => a.localeCompare(b))).toEqual([
      "fixture-a/m1",
      "fixture-b/m2",
    ]);
    const costs = await t.reports.costs({ ...windowOf(t, 7), groupBy: "day", timeZone: "UTC" });
    if (!costs.ok) throw new Error("costs failed");
    expect(costs.value.total.cost).toEqual({
      status: "partial",
      nanoUsd: 10 * NANO,
      unpricedRecords: 1,
    });
  });
});
