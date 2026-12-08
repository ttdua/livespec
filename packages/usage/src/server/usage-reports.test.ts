import { afterAll, expect, test } from "bun:test";
import { idOf, type DomainEvent, type EventType } from "@livespec/contracts";
import { StaticPriceCatalog, setupUsage, usageRecord } from "../testing.ts";

const beds: Awaited<ReturnType<typeof setupUsage>>[] = [];
afterAll(() => Promise.all(beds.map((b) => b.dispose())));
const bed = async () => {
  const b = await setupUsage({
    catalog: new StaticPriceCatalog([
      {
        provider: "p",
        modelId: "m",
        rates: { input: 1, output: 0, cacheRead: 0, cacheWrite: 0 },
      },
    ]),
  });
  beds.push(b);
  return b;
};

const P1 = idOf("project", "P1");
const P2 = idOf("project", "P2");
const C1 = idOf("change", "C1");
const C2 = idOf("change", "C2");
const U1 = idOf("unit", "U1");
const day = (d: number, h = 0) => new Date(Date.UTC(2026, 11, d, h));
const window = { from: day(1), to: day(10) };
const tokens = { input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0 };
const rec = (id: string, extra: object) =>
  usageRecord({ id: idOf("usage-record", id), at: day(2), modelId: "p/m", tokens, ...extra });

test("filters narrow the records by project and change", async () => {
  const b = await bed();
  await b.usage.record(rec("a", { projectId: P1, changeId: C1 }));
  await b.usage.record(rec("b", { projectId: P1, changeId: C2 }));
  await b.usage.record(rec("c", { projectId: P2, changeId: C1 }));
  const total = async (q: object) => {
    const r = await b.reports.costs({ ...window, groupBy: "project", ...q });
    if (!r.ok) throw new Error("refused");
    return r.value.total.records;
  };
  expect(await total({})).toBe(3);
  expect(await total({ projectId: P1 })).toBe(2);
  expect(await total({ projectId: P1, changeId: C1 })).toBe(1);
});

test("from >= to and an unknown time zone are invalid-query", async () => {
  const b = await bed();
  const same = await b.reports.costs({ from: day(2), to: day(2), groupBy: "day" });
  expect(!same.ok && same.error.code).toBe("invalid-query");
  const zone = await b.reports.costs({ ...window, groupBy: "day", timeZone: "Mars/Base" });
  expect(!zone.ok && zone.error.code).toBe("invalid-query");
  const wf = await b.reports.workflow({ from: day(3), to: day(2) });
  expect(!wf.ok && wf.error.code).toBe("invalid-query");
});

const ev = (type: EventType, id: string, payload: object, at: Date): DomainEvent =>
  ({
    id: idOf("event", id),
    type,
    occurredAt: at,
    projectId: P1,
    payload,
  }) as unknown as DomainEvent;

test("workflow reports cost per merged change and first-attempt green rate", async () => {
  const b = await bed();
  await b.usage.record(rec("w1", { projectId: P1, changeId: C1, unitId: U1 }));
  await b.emit([
    ev("change.created", "e1", { changeId: C1, name: "n" }, day(2)),
    ev(
      "unit.attempt-finished",
      "e2",
      { changeId: C1, unitId: U1, round: 1, outcome: "green" },
      day(3),
    ),
    ev("change.merged", "e3", { changeId: C1, sha: "abc" }, day(4)),
  ]);
  const r = await b.reports.workflow({ ...window, projectId: P1 });
  if (!r.ok) throw new Error("refused");
  expect(r.value.costPerMergedChange).toEqual({ status: "priced", nanoUsd: 1_000_000_000 });
  expect(r.value.units.firstAttemptGreenRate).toBe(1);
  expect(r.value.costPerChange).toEqual([
    { changeId: C1, cost: { status: "priced", nanoUsd: 1_000_000_000 } },
  ]);
});

const from3 = { from: day(3), to: day(10) };

test("a record is attributed to the round using attempts finished before the window", async () => {
  const b = await bed();
  await b.usage.record(rec("r-in", { projectId: P1, changeId: C1, unitId: U1, at: day(4) }));
  await b.emit([
    ev(
      "unit.attempt-finished",
      "a1",
      { changeId: C1, unitId: U1, round: 1, outcome: "red" },
      day(2),
    ),
    ev(
      "unit.attempt-finished",
      "a2",
      { changeId: C1, unitId: U1, round: 2, outcome: "green" },
      day(5),
    ),
  ]);
  const r = await b.reports.workflow({ ...from3, projectId: P1 });
  if (!r.ok) throw new Error("refused");
  expect(r.value.units.costPerRound).toEqual([
    { unitId: U1, round: 2, cost: { status: "priced", nanoUsd: 1_000_000_000 } },
  ]);
});

test("cost per merged change includes records before the window", async () => {
  const b = await bed();
  await b.usage.record(rec("m-out", { projectId: P1, changeId: C2, at: day(1) }));
  await b.usage.record(rec("m-in", { projectId: P1, changeId: C2, at: day(4) }));
  await b.emit([ev("change.merged", "m1", { changeId: C2, sha: "abc" }, day(5))]);
  const r = await b.reports.workflow({ ...from3, projectId: P1 });
  if (!r.ok) throw new Error("refused");
  expect(r.value.costPerMergedChange).toEqual({ status: "priced", nanoUsd: 2_000_000_000 });
});

test("the price of a model is resolved once per call", async () => {
  const seen: string[] = [];
  const inner = new StaticPriceCatalog([
    { provider: "p", modelId: "m", rates: { input: 1, output: 0, cacheRead: 0, cacheWrite: 0 } },
  ]);
  const b = await setupUsage({
    catalog: {
      rates(provider, modelId) {
        seen.push(`${provider}/${modelId}`);
        return inner.rates(provider, modelId);
      },
    },
  });
  beds.push(b);
  for (let i = 0; i < 5; i++) await b.usage.record(rec(`a${i}`, {}));
  for (let i = 0; i < 5; i++) await b.usage.record(rec(`b${i}`, { modelId: "p/other" }));
  const r = await b.reports.costs({ ...window, groupBy: "model" });
  expect(r.ok).toBe(true);
  expect([...seen].sort()).toEqual(["p/m", "p/other"]);
});
