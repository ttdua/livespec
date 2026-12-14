import type { UsageRow } from "@livespec/usage";
import { formatCost } from "./format.ts";

export type ChartMode = "cost" | "tokens";

export type ChartBar = {
  day: string;
  total: number;
  label: string;
  segments: { key: string; value: number }[];
};

export type ChartLayout = { bars: ChartBar[]; max: number; total: number };

const TOKEN_KINDS = ["input", "output", "cacheRead", "cacheWrite"] as const;
const NONE = "None";

type Costed = Pick<UsageRow, "key" | "cost">;

/** Unpriced usage contributes no amount: its bar stays at zero and says "Unpriced". */
const nanoOf = ({ cost }: Costed): number => (cost.status === "unpriced" ? 0 : cost.nanoUsd);

function costBar(row: UsageRow): ChartBar {
  const day = row.key ?? NONE;
  const segments = (row.stack ?? [row]).map((s) => ({ key: s.key ?? NONE, value: nanoOf(s) }));
  const total = segments.reduce((n, s) => n + s.value, 0);
  const shown = formatCost(row.cost);
  const text = shown.amount === "Unpriced" ? "Unpriced" : [shown.amount, shown.unpriced].join(" ");
  return { day, total, label: `${day}: ${text.trim()}`, segments };
}

function tokenBar(row: UsageRow): ChartBar {
  const day = row.key ?? NONE;
  const segments = TOKEN_KINDS.map((key) => ({ key, value: row.tokens[key] }));
  const total = segments.reduce((n, s) => n + s.value, 0);
  return { day, total, label: `${day}: ${total.toLocaleString("en-US")} tokens`, segments };
}

/** One bar per day row; the layout total is the sum of the bars. */
export function layoutChart(rows: readonly UsageRow[], mode: ChartMode): ChartLayout {
  const bars = rows.map(mode === "cost" ? costBar : tokenBar);
  return {
    bars,
    max: bars.reduce((m, b) => Math.max(m, b.total), 0),
    total: bars.reduce((n, b) => n + b.total, 0),
  };
}
