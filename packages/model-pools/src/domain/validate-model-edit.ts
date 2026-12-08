import {
  isOneOf,
  CAPABILITY_TAGS,
  MODEL_TIERS,
  OPERATING_TRAITS,
  type Result,
  type Scored,
} from "@livespec/contracts";
import { isNonNegativeNumber, isObject, isPositiveInteger, isScore, omit } from "./fields.ts";
import { IssueCollector, invalidModel, type InvalidModel } from "./issues.ts";
import type { ModelCost, ModelPatch, WorkerModel } from "./values.ts";

const SCORED: readonly Scored[] = [...CAPABILITY_TAGS, ...OPERATING_TRAITS];
const COST_KEYS = ["input", "output", "cacheRead", "cacheWrite"] as const;

function applyTier(c: IssueCollector, m: WorkerModel, raw: unknown): WorkerModel {
  if (raw === undefined) return m;
  if (raw === null) return omit(m, ["tier", "tierSource"]);
  if (!isOneOf(MODEL_TIERS, raw)) {
    c.at("tier", `must be one of ${MODEL_TIERS.join(", ")}`);
    return m;
  }
  return { ...m, tier: raw, tierSource: "user" };
}

function applyScores(c: IssueCollector, m: WorkerModel, raw: unknown): WorkerModel {
  if (raw === undefined) return m;
  if (!isObject(raw)) {
    c.at("scores", "must be an object");
    return m;
  }
  const merged: Partial<Record<Scored, number>> = { ...m.scores };
  for (const [key, value] of Object.entries(raw)) {
    if (!isOneOf(SCORED, key)) {
      c.at(`scores.${key}`, "is not a capability tag or operating trait");
    } else if (!isScore(value)) {
      c.at(`scores.${key}`, "must be a number from 0 to 1");
    } else {
      merged[key] = value;
    }
  }
  return { ...m, scores: merged, scoresSource: "user" };
}

function applyCost(c: IssueCollector, m: WorkerModel, raw: unknown): WorkerModel {
  if (raw === undefined) return m;
  if (!isObject(raw)) {
    c.at("cost", "must be an object");
    return m;
  }
  const cost: Record<string, number> = {};
  for (const key of COST_KEYS) {
    const value = raw[key];
    if (value === undefined) continue;
    if (isNonNegativeNumber(value)) cost[key] = value;
    else c.at(`cost.${key}`, "must be a non-negative number");
  }
  return { ...m, cost: cost as ModelCost };
}

function applyBreaksCache(c: IssueCollector, m: WorkerModel, raw: unknown): WorkerModel {
  if (raw === undefined) return m;
  if (raw === null) return omit(m, ["breaksCache", "breaksCacheSource"]);
  if (typeof raw !== "boolean") {
    c.at("breaksCache", "must be a boolean or null");
    return m;
  }
  return { ...m, breaksCache: raw, breaksCacheSource: "user" };
}

function applySessionLimit(c: IssueCollector, m: WorkerModel, raw: unknown): WorkerModel {
  if (raw === undefined) return m;
  if (raw === null) return omit(m, ["sessionLimit"]);
  if (!isPositiveInteger(raw)) {
    c.at("sessionLimit", "must be an integer of at least 1 or null");
    return m;
  }
  return { ...m, sessionLimit: raw };
}

function applyEnabled(c: IssueCollector, m: WorkerModel, raw: unknown): WorkerModel {
  if (raw === undefined) return m;
  if (typeof raw !== "boolean") {
    c.at("enabled", "must be a boolean");
    return m;
  }
  return { ...m, enabled: raw };
}

/** Validates a user edit of a model; a rejected edit returns the error and leaves the model unchanged. */
export function applyUserEdit(
  m: WorkerModel,
  patch: ModelPatch,
): Result<WorkerModel, InvalidModel> {
  const c = new IssueCollector();
  let next = applyTier(c, m, patch.tier);
  next = applyScores(c, next, patch.scores);
  next = applyCost(c, next, patch.cost);
  next = applyBreaksCache(c, next, patch.breaksCache);
  next = applySessionLimit(c, next, patch.sessionLimit);
  next = applyEnabled(c, next, patch.enabled);
  return c.finish(() => next, invalidModel);
}
