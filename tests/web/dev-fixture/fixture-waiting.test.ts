import { expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { createFixtureWaiting } from "../../../apps/web/src/lib/features/dev-fixture/server/fixture-waiting.ts";

const p1 = idOf("project", "p1");
const seededOnly = (w: ReturnType<typeof createFixtureWaiting>) =>
  w.decorate({ list: async () => [] });
const row = (id: string) => ({ id: idOf("request", id) });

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

test("adding the same id twice lists it once", async () => {
  const w = createFixtureWaiting();
  w.add(p1, row("r1"));
  w.add(p1, row("r1"));
  expect(await seededOnly(w).list(p1)).toEqual([row("r1")]);
});

const realOf = (rows: readonly ReturnType<typeof row>[]) => ({ list: async () => rows });

test("decorate lists the fake rows and then the real ones whose id is not among them", async () => {
  const w = createFixtureWaiting();
  const source = w.decorate(realOf([row("r2"), row("r1"), row("r3")]));
  w.add(p1, row("r1"));
  w.add(p1, row("r2"));
  expect(await source.list(p1)).toEqual([row("r1"), row("r2"), row("r3")]);
});

test("clear empties the fake rows and keeps the real ones", async () => {
  const w = createFixtureWaiting();
  const source = w.decorate(realOf([row("r3")]));
  w.add(p1, row("r1"));
  w.clear();
  expect(await source.list(p1)).toEqual([row("r3")]);
});
