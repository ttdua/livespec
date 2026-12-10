import { err, ok, type Result } from "@livespec/contracts";
import { invalidPrice, type InvalidPrice, type UsageIssue } from "./issues.ts";
import type { ModelAlias, PriceOverride } from "./prices.ts";

const RATE_KEYS = ["input", "output", "cacheRead", "cacheWrite"] as const;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const isId = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";
const isRate = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;

export function validateOverride(raw: unknown): Result<PriceOverride, InvalidPrice> {
  const o = isRecord(raw) ? raw : {};
  const issues: UsageIssue[] = [];
  if (!isId(o.modelId)) issues.push({ path: "modelId", message: "must be a non-empty string" });
  const rates = isRecord(o.rates) ? o.rates : undefined;
  if (rates === undefined) issues.push({ path: "rates", message: "must be an object" });
  for (const k of RATE_KEYS) {
    if (rates !== undefined && !isRate(rates[k])) {
      issues.push({
        path: `rates.${k}`,
        message: "must be a finite number of at least 0",
      });
    }
  }
  if (issues.length > 0 || rates === undefined || !isId(o.modelId)) {
    return err(invalidPrice(issues));
  }
  const [input, output, cacheRead, cacheWrite] = RATE_KEYS.map((k) => rates[k]);
  return ok({
    modelId: o.modelId.trim(),
    rates: { input, output, cacheRead, cacheWrite } as PriceOverride["rates"],
  });
}

export function validateAlias(raw: unknown): Result<ModelAlias, InvalidPrice> {
  const o = isRecord(raw) ? raw : {};
  const issues: UsageIssue[] = [];
  if (!isId(o.from)) issues.push({ path: "from", message: "must be a non-empty string" });
  if (!isId(o.to)) issues.push({ path: "to", message: "must be a non-empty string" });
  if (issues.length === 0 && isId(o.from) && isId(o.to)) {
    if (o.from.trim() === o.to.trim()) {
      issues.push({ path: "to", message: "an alias must not map a model onto itself" });
    }
  }
  if (issues.length > 0 || !isId(o.from) || !isId(o.to)) return err(invalidPrice(issues));
  return ok({ from: o.from.trim(), to: o.to.trim() });
}
