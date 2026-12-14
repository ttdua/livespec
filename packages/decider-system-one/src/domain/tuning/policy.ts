import { domainError, err, ok, type DomainError, type Result } from "@livespec/contracts";
import type { TuningPolicy } from "./types.ts";

export const POLICY_SEED: TuningPolicy = {
  window: 500,
  minWindow: 100,
  cooldown: 100,
  band: 5,
  frontierBand: 1,
  anchor: 0.75,
  qualityGap: 10,
  roundsGap: 0.5,
  minUnits: 20,
  raisedMax: 20,
  flipFlopMax: 10,
  marginStep: 0.05,
  marginMax: 0.3,
};

export function validatePolicy(
  p: TuningPolicy,
): Result<TuningPolicy, DomainError<"invalid-policy">> {
  const given = new Map<string, unknown>(Object.entries(p));
  const issues = Object.keys(POLICY_SEED)
    .filter((key) => {
      const v = given.get(key);
      return typeof v !== "number" || !Number.isFinite(v) || v <= 0;
    })
    .map((path) => ({ path, message: "must be a positive finite number" }));
  if (issues.length === 0 && p.minWindow > p.window) {
    issues.push({ path: "minWindow", message: "must not exceed window" });
  }
  if (issues.length === 0) return ok(p);
  const summary = issues.map((i) => `${i.path} ${i.message}`).join("; ");
  return err(domainError("invalid-policy", `invalid policy: ${summary}`, { issues }));
}
