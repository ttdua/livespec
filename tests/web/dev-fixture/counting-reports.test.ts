import { afterAll, expect, test } from "bun:test";
import { setupUsage } from "@livespec/usage/testing";
import { countingReports } from "../../../apps/web/src/lib/features/dev-fixture/server/counting-reports.ts";

const beds: Awaited<ReturnType<typeof setupUsage>>[] = [];
afterAll(() => Promise.all(beds.map((b) => b.dispose())));
const bed = async () => {
  const t = await setupUsage();
  beds.push(t);
  return t;
};

test("counts costs and workflow calls until reset", async () => {
  const t = await bed();
  const from = new Date("2026-12-01T00:00:00Z");
  const to = new Date("2026-12-08T00:00:00Z");
  const reports = countingReports(t.reports);
  await reports.costs({ from, to, groupBy: "day", timeZone: "UTC" });
  await reports.costs({ from, to, groupBy: "day", timeZone: "UTC" });
  await reports.workflow({ from, to });
  expect(reports.calls()).toBe(3);
  reports.reset();
  expect(reports.calls()).toBe(0);
});
