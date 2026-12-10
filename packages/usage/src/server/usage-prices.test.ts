import { afterAll, expect, test } from "bun:test";
import { idOf, type DomainError, type Result } from "@livespec/contracts";
import { StaticPriceCatalog, setupUsage, usageRecord } from "../testing.ts";

const rates = (input: number) => ({ input, output: 0, cacheRead: 0, cacheWrite: 0 });
const registry = new StaticPriceCatalog([
  { provider: "p", modelId: "m", rates: { ...rates(1), output: 2 } },
]);
const beds: Awaited<ReturnType<typeof setupUsage>>[] = [];
afterAll(() => Promise.all(beds.map((b) => b.dispose())));

async function bed() {
  const b = await setupUsage({ catalog: registry });
  beds.push(b);
  return b;
}

const window = { from: new Date("2026-11-01T00:00:00Z"), to: new Date("2026-12-31T00:00:00Z") };
const total = async (b: Awaited<ReturnType<typeof bed>>) => {
  const r = await b.reports.costs({ ...window, groupBy: "model" });
  if (!r.ok) throw new Error("costs refused");
  return r.value.total.cost;
};
const tokens = { input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0 };

test("an invalid price is refused and nothing is stored", async () => {
  const b = await bed();
  const r = await b.prices.setOverride({ modelId: "p/m", rates: { ...rates(-1) } });
  expect(r.ok).toBe(false);
  expect((await b.prices.list()).overrides).toEqual([]);
  const a = await b.prices.setAlias({ from: "x", to: "x" });
  expect(a.ok).toBe(false);
  expect((await b.prices.list()).aliases).toEqual([]);
});

test("override, alias and removal change costs of records stored before", async () => {
  const b = await bed();
  await b.usage.record(usageRecord({ modelId: "p/m", tokens }));
  expect(await total(b)).toEqual({ status: "priced", nanoUsd: 1_000_000_000 });
  await b.prices.setOverride({ modelId: " p/m ", rates: rates(3) });
  expect(await total(b)).toEqual({ status: "priced", nanoUsd: 3_000_000_000 });
  expect((await b.prices.list()).overrides[0]?.modelId).toBe("p/m");
  expect(await b.prices.removeOverride("p/m")).toBe(true);
  expect(await total(b)).toEqual({ status: "priced", nanoUsd: 1_000_000_000 });
  await b.usage.record(usageRecord({ id: idOf("usage-record", "u2"), modelId: "unknown", tokens }));
  expect((await total(b)).status).toBe("partial");
  await b.prices.setAlias({ from: "unknown", to: "p/m" });
  expect(await total(b)).toEqual({ status: "priced", nanoUsd: 2_000_000_000 });
  expect(await b.prices.removeAlias("unknown")).toBe(true);
  expect((await total(b)).status).toBe("partial");
});

test("removal trims ids", async () => {
  const b = await bed();
  await b.prices.setOverride({ modelId: "p/m", rates: rates(3) });
  await b.prices.setAlias({ from: "x", to: "p/m" });
  expect(await b.prices.removeOverride(" p/m ")).toBe(true);
  expect(await b.prices.removeAlias(" x ")).toBe(true);
});

const types = (b: Awaited<ReturnType<typeof bed>>) => b.bus.published.map((e) => e.type);
const changed = (b: Awaited<ReturnType<typeof bed>>) =>
  b.bus.published.map((e) => (e.payload as { changed?: unknown }).changed);

test("a price change is announced after it is stored", async () => {
  const b = await bed();
  let seen: unknown;
  b.bus.subscribe("usage.settings-changed", async () => {
    seen = (await b.prices.list()).overrides.length;
  });
  await b.prices.setOverride({ modelId: "p/m", rates: rates(3) });
  await b.prices.setAlias({ from: "x", to: "p/m" });
  expect(seen).toBe(1);
  expect(types(b)).toEqual(["usage.settings-changed", "usage.settings-changed"]);
  expect(changed(b)).toEqual([["priceOverride"], ["modelAlias"]]);
});

test("an unchanged price or alias publishes nothing", async () => {
  const b = await bed();
  await b.prices.setOverride({ modelId: "p/m", rates: rates(3) });
  await b.prices.setAlias({ from: "x", to: "p/m" });
  const before = b.bus.published.length;
  await b.prices.setOverride({ modelId: "p/m", rates: rates(3) });
  await b.prices.setAlias({ from: "x", to: "p/m" });
  expect(b.bus.published).toHaveLength(before);
  await b.prices.setOverride({ modelId: "p/m", rates: rates(4) });
  await b.prices.setAlias({ from: "x", to: "p/n" });
  expect(b.bus.published).toHaveLength(before + 2);
});

test("removal publishes only when a row was removed", async () => {
  const b = await bed();
  expect(await b.prices.removeOverride("p/m")).toBe(false);
  expect(await b.prices.removeAlias("x")).toBe(false);
  expect(b.bus.published).toEqual([]);
  await b.prices.setOverride({ modelId: "p/m", rates: rates(3) });
  await b.prices.setAlias({ from: "x", to: "p/m" });
  await b.prices.removeOverride("p/m");
  await b.prices.removeAlias("x");
  expect(changed(b)).toEqual([
    ["priceOverride"],
    ["modelAlias"],
    ["priceOverride"],
    ["modelAlias"],
  ]);
});

test("a refused price publishes nothing and names its fields", async () => {
  const b = await bed();
  const o = await b.prices.setOverride({ modelId: "p/m", rates: { ...rates(-1) } });
  const a = await b.prices.setAlias({ from: "x", to: "x" });
  expect(b.bus.published).toEqual([]);
  expect(o.ok).toBe(false);
  expect(a.ok).toBe(false);
  const paths = (r: Result<unknown, DomainError<"invalid-price">>) =>
    !r.ok ? (r.error.details as { issues: { path: string }[] }).issues.map((i) => i.path) : [];
  expect(paths(o)).toContain("rates.input");
  expect(paths(a).length).toBeGreaterThan(0);
});
