import type { UsageRow } from "@livespec/usage";
import { formatCost } from "./format.ts";

export type ChartMode = "cost" | "tokens";

/** `text` is the segment's value as shown: money in cost mode, a token count in tokens mode. */
export type ChartSegment = { key: string; value: number; text: string };

export type ChartBar = {
  day: string;
  total: number;
  label: string;
  segments: ChartSegment[];
};

export type ChartLayout = { bars: ChartBar[]; max: number; total: number };

const TOKEN_KINDS = ["input", "output", "cacheRead", "cacheWrite"] as const;
const NONE = "None";

type Costed = Pick<UsageRow, "key" | "cost">;

/** Unpriced usage contributes no amount: its bar stays at zero and says "Unpriced". */
const nanoOf = ({ cost }: Costed): number => (cost.status === "unpriced" ? 0 : cost.nanoUsd);

function costText(cost: UsageRow["cost"]): string {
  const { amount, unpriced } = formatCost(cost);
  return amount === "Unpriced" || unpriced === undefined ? amount : `${amount} ${unpriced}`;
}

function costBar(row: UsageRow): ChartBar {
  const day = row.key ?? NONE;
  const segments = (row.stack ?? [row]).map((s) => ({
    key: s.key ?? NONE,
    value: nanoOf(s),
    text: costText(s.cost),
  }));
  const total = segments.reduce((n, s) => n + s.value, 0);
  return { day, total, label: `${day}: ${costText(row.cost)}`, segments };
}

function tokenBar(row: UsageRow): ChartBar {
  const day = row.key ?? NONE;
  const segments = TOKEN_KINDS.map((key) => ({
    key,
    value: row.tokens[key],
    text: row.tokens[key].toLocaleString("en-US"),
  }));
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
