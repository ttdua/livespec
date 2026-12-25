import { expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { createFixtureWaiting } from "../../../apps/web/src/lib/features/dev-fixture/server/fixture-waiting.ts";

const p1 = idOf("project", "p1");
const seededOnly = (w: ReturnType<typeof createFixtureWaiting>) =>
  w.decorate({ list: async () => [] });
const row = (id: string, round = 1) => ({
  id: idOf("request", id),
  round,
  ask: `ask ${id}`,
  whyNow: `why ${id}`,
});

test("lists seeded rows per project, oldest first", async () => {
  const w = createFixtureWaiting();
  w.add(p1, row("r1"));
  w.add(p1, row("r2"));
  w.add(idOf("project", "p2"), row("r3"));
  expect((await seededOnly(w).list(p1)).map((r) => r.id)).toEqual([
    idOf("request", "r1"),
    idOf("request", "r2"),
  ]);
  expect(await seededOnly(w).list(idOf("project", "none"))).toEqual([]);
});

test("clear empties the store", async () => {
  const w = createFixtureWaiting();
  w.add(p1, row("r1"));
  w.clear();
  expect(await seededOnly(w).list(p1)).toEqual([]);
});

test("add replaces a row with the same id and round", async () => {
  const w = createFixtureWaiting();
  w.add(p1, row("r1"));
  w.add(p1, { ...row("r1"), ask: "changed" });
  w.add(p1, row("r1", 2));
  const rows = await seededOnly(w).list(p1);
  expect(rows.map((r) => [r.round, r.ask])).toEqual([
    [1, "changed"],
    [2, "ask r1"],
  ]);
});

const realOf = (rows: readonly ReturnType<typeof row>[]) => ({ list: async () => rows });

test("decorate lists the fake rows and then the real ones whose id is not among them", async () => {
  const w = createFixtureWaiting();
  const source = w.decorate(realOf([row("r2"), row("r1", 2), row("r3")]));
  w.add(p1, row("r1"));
  w.add(p1, row("r2"));
  const rows = await source.list(p1);
  expect(rows.map((r) => [r.id, r.round])).toEqual([
    [idOf("request", "r1"), 1],
    [idOf("request", "r2"), 1],
    [idOf("request", "r3"), 1],
  ]);
});

test("clear empties the fake rows and keeps the real ones", async () => {
  const w = createFixtureWaiting();
  const source = w.decorate(realOf([row("r3")]));
  w.add(p1, row("r1"));
  w.clear();
  expect((await source.list(p1)).map((r) => r.id)).toEqual([idOf("request", "r3")]);
});
