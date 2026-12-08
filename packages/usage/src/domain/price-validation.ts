import { domainError, err, ok, type DomainError, type Result } from "@livespec/contracts";
import type { ModelAlias, PriceOverride } from "./prices.ts";

type Invalid = DomainError<"invalid-price">;

const RATE_KEYS = ["input", "output", "cacheRead", "cacheWrite"] as const;

const invalid = (message: string) => err(domainError("invalid-price", message));
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const isId = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";
const isRate = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;

export function validateOverride(raw: unknown): Result<PriceOverride, Invalid> {
  if (!isRecord(raw) || !isId(raw.modelId)) return invalid("modelId must be a non-empty string");
  const rates = raw.rates;
  if (!isRecord(rates)) return invalid("rates must be an object");
  const [input, output, cacheRead, cacheWrite] = RATE_KEYS.map((k) => rates[k]);
  if (![input, output, cacheRead, cacheWrite].every(isRate)) {
    return invalid("each rate must be a finite number of at least 0");
  }
  return ok({
    modelId: raw.modelId.trim(),
    rates: { input, output, cacheRead, cacheWrite } as PriceOverride["rates"],
  });
}

export function validateAlias(raw: unknown): Result<ModelAlias, Invalid> {
  if (!isRecord(raw) || !isId(raw.from) || !isId(raw.to)) {
    return invalid("from and to must be non-empty strings");
  }
  const from = raw.from.trim();
  const to = raw.to.trim();
  if (from === to) return invalid("an alias must not map a model onto itself");
  return ok({ from, to });
}
