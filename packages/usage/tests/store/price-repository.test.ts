import { afterAll, expect, test } from "bun:test";
import type { OutboxTables } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import { usageMigrations } from "../../src/store/migrations.ts";
import { PriceRepository } from "../../src/store/price-repository.ts";
import type { UsageTables } from "../../src/store/schema.ts";

const NOW = new Date("2026-12-01T00:00:00.000Z");
const stores: { dispose(): Promise<void> }[] = [];
afterAll(() => Promise.all(stores.map((s) => s.dispose())));

async function repo() {
  const store = await createTestStore<OutboxTables & UsageTables>({ modules: [usageMigrations] });
  stores.push(store);
  return new PriceRepository(store.db);
}

const rates = { input: 0.011, output: 0.2, cacheRead: 0.003, cacheWrite: 0.05 };

test("an empty book has no overrides or aliases", async () => {
  const book = await (await repo()).book();
  expect(book.overrides.size).toBe(0);
  expect(book.aliases.size).toBe(0);
});

test("override set, replace and remove round-trip", async () => {
  const r = await repo();
  await r.setOverride({ modelId: "p/m", rates }, NOW);
  expect((await r.book()).overrides.get("p/m")).toEqual(rates);
  await r.setOverride({ modelId: "p/m", rates: { ...rates, input: 1 } }, NOW);
  expect((await r.book()).overrides.get("p/m")?.input).toBe(1);
  expect(await r.removeOverride("p/m")).toBe(true);
  expect(await r.removeOverride("p/m")).toBe(false);
  expect((await r.book()).overrides.size).toBe(0);
});

test("alias set, replace and remove round-trip", async () => {
  const r = await repo();
  await r.setAlias({ from: "a", to: "b" }, NOW);
  await r.setAlias({ from: "a", to: "c" }, NOW);
  expect((await r.book()).aliases).toEqual(new Map([["a", "c"]]));
  expect(await r.removeAlias("a")).toBe(true);
  expect(await r.removeAlias("a")).toBe(false);
  expect((await r.book()).aliases.size).toBe(0);
});
