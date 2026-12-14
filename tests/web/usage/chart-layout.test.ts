import { expect, test } from "bun:test";
import type { UsageRow, UsageSubRow } from "@livespec/usage";
import { layoutChart } from "../../../apps/web/src/lib/features/usage/domain/chart-layout.ts";

const tokens = (input: number, output = 0, cacheRead = 0, cacheWrite = 0) => ({
  input,
  output,
  cacheRead,
  cacheWrite,
});
const priced = (nanoUsd: number) => ({ status: "priced" as const, nanoUsd });
const sub = (key: string, nanoUsd: number): UsageSubRow => ({
  key,
  cost: priced(nanoUsd),
  tokens: tokens(1),
  records: 1,
});
const day = (key: string, stack: UsageSubRow[]): UsageRow => ({
  key,
  cost: priced(stack.reduce((n, s) => n + (s.cost.status === "priced" ? s.cost.nanoUsd : 0), 0)),
  tokens: tokens(stack.length),
  records: stack.length,
  stack,
});

const rows = [
  day("2026-12-01", [sub("anthropic", 1e9), sub("openai", 2e9)]),
  day("2026-12-02", [sub("anthropic", 4e9), sub("openai", 1e9)]),
];

test("cost mode: bar totals are the sum of segments and layout total the sum of bars", () => {
  const layout = layoutChart(rows, "cost");
  for (const bar of layout.bars) {
    expect(bar.total).toBe(bar.segments.reduce((n, s) => n + s.value, 0));
  }
  expect(layout.total).toBe(8e9);
  expect(layout.max).toBe(5e9);
  expect(layout.bars[0]?.label).toBe("2026-12-01: $3.00");
  expect(layout.bars[0]?.segments).toEqual([
    { key: "anthropic", value: 1e9, text: "$1.00" },
    { key: "openai", value: 2e9, text: "$2.00" },
  ]);
});

test("tokens mode: one segment per token kind", () => {
  const row: UsageRow = {
    key: "2026-12-01",
    cost: priced(0),
    tokens: tokens(10, 20, 30, 40),
    records: 1,
  };
  const layout = layoutChart([row], "tokens");
  expect(layout.bars[0]?.segments).toEqual([
    { key: "input", value: 10, text: "10" },
    { key: "output", value: 20, text: "20" },
    { key: "cacheRead", value: 30, text: "30" },
    { key: "cacheWrite", value: 40, text: "40" },
  ]);
  expect(layout.total).toBe(100);
});

test("empty rows give no bars", () => {
  expect(layoutChart([], "cost")).toEqual({ bars: [], max: 0, total: 0 });
});

test("an all-unpriced day still has a zero bar labelled Unpriced", () => {
  const row: UsageRow = {
    key: "2026-12-03",
    cost: { status: "unpriced", unpricedRecords: 2 },
    tokens: tokens(5),
    records: 2,
    stack: [
      { key: "x", cost: { status: "unpriced", unpricedRecords: 2 }, tokens: tokens(5), records: 2 },
    ],
  };
  const layout = layoutChart([row], "cost");
  expect(layout.bars).toHaveLength(1);
  expect(layout.bars[0]?.total).toBe(0);
  expect(layout.bars[0]?.label).toBe("2026-12-03: Unpriced");
  expect(layout.bars[0]?.segments[0]?.text).toBe("Unpriced");
});
