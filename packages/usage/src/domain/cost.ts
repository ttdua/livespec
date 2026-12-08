import type { TokenUsage } from "@livespec/contracts";
import type { ModelRates, ModelRateTier, ResolvedPrice } from "./prices.ts";

export type RecordCost =
  | { kind: "priced"; nanoUsd: number; source: "registry" | "override" }
  | { kind: "unpriced" };

export type CostSummary =
  | { status: "priced"; nanoUsd: number }
  | { status: "partial"; nanoUsd: number; unpricedRecords: number }
  | { status: "unpriced"; unpricedRecords: number };

const NANO_PER_USD_PER_MILLION = 1000;

type Rates = Omit<ModelRates, "tiers">;

const tierFor = (rates: ModelRates, inputSide: number): Rates =>
  (rates.tiers ?? []).reduce<ModelRateTier | undefined>(
    (best, t) =>
      inputSide > t.inputTokensAbove &&
      (best === undefined || t.inputTokensAbove > best.inputTokensAbove)
        ? t
        : best,
    undefined,
  ) ?? rates;

const roundHalfUp = (x: number) => Math.floor(x + 0.5);
const kindCost = (ratePerMillion: number, tokens: number) =>
  roundHalfUp(ratePerMillion * tokens * NANO_PER_USD_PER_MILLION);

/** Rate per token kind x tokens x 1000 nano-USD, rounded half up per kind; tier by input + cache tokens. */
export function costOf(tokens: TokenUsage, price: ResolvedPrice): RecordCost {
  if (price.kind === "unpriced") return { kind: "unpriced" };
  const r = tierFor(price.rates, tokens.input + tokens.cacheRead + tokens.cacheWrite);
  const nanoUsd =
    kindCost(r.input, tokens.input) +
    kindCost(r.output, tokens.output) +
    kindCost(r.cacheRead, tokens.cacheRead) +
    kindCost(r.cacheWrite, tokens.cacheWrite);
  return { kind: "priced", nanoUsd, source: price.source };
}

export function sumCosts(costs: Iterable<RecordCost>): CostSummary {
  let nanoUsd = 0;
  let pricedRecords = 0;
  let unpricedRecords = 0;
  for (const c of costs) {
    if (c.kind === "priced") {
      nanoUsd += c.nanoUsd;
      pricedRecords += 1;
    } else unpricedRecords += 1;
  }
  if (unpricedRecords === 0) return { status: "priced", nanoUsd };
  if (pricedRecords === 0) return { status: "unpriced", unpricedRecords };
  return { status: "partial", nanoUsd, unpricedRecords };
}
