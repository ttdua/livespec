import type { CostSummary } from "@livespec/usage";

export type FormattedCost = { amount: string; unpriced?: string };

const NANO_PER_USD = 1_000_000_000;
const CENT = 0.01;

const usd = (digits: number) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
const cents = usd(2);
const subCent = usd(4);
const MIN_SHOWN_USD = 0.0001;

/** Integer nano-USD as dollars: 2 decimals, 4 below one cent. */
function formatNano(nanoUsd: number): string {
  const dollars = nanoUsd / NANO_PER_USD;
  if (dollars > 0 && dollars < MIN_SHOWN_USD) return `<${subCent.format(MIN_SHOWN_USD)}`;
  return dollars > 0 && dollars < CENT ? subCent.format(dollars) : cents.format(dollars);
}

const records = (n: number) => `${n} ${n === 1 ? "record" : "records"}`;

/** Priced shows its amount; partial adds the unpriced count; unpriced is never shown as zero. */
export function formatCost(cost: CostSummary): FormattedCost {
  switch (cost.status) {
    case "priced":
      return { amount: formatNano(cost.nanoUsd) };
    case "partial":
      return {
        amount: formatNano(cost.nanoUsd),
        unpriced: `+ ${cost.unpricedRecords} unpriced`,
      };
    case "unpriced":
      return { amount: "Unpriced", unpriced: records(cost.unpricedRecords) };
    default:
      throw new Error(`unknown cost status ${String(cost satisfies never)}`);
  }
}

export function formatMetricCost(cost: CostSummary | "none"): FormattedCost {
  return cost === "none" ? { amount: "No data" } : formatCost(cost);
}

export function formatRate(rate?: number): string {
  return rate === undefined ? "No data" : `${Math.round(rate * 100)}%`;
}
