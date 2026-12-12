import { isOneOf, MODEL_TIERS, parseId, type ModelRef, type Scored } from "@livespec/contracts";
import {
  isNonNegativeNumber,
  isObject,
  isPositiveInteger,
  isScore,
  isStringArray,
  nonEmpty,
  omitUndefined,
  type Obj,
} from "../domain/fields.ts";
import { IssueCollector, type PoolIssue } from "../domain/issues.ts";
import {
  CHECK_FAILURE_CODES,
  SCORE_SOURCES,
  SCORED,
  SKILL_DELIVERIES,
  TRAIT_SOURCES,
  type CheckResult,
  type ModelCost,
  type ScoreSource,
  type TraitSource,
  type WorkerAgent,
  type WorkerModel,
} from "../domain/values.ts";
import type { AgentModelsTable, AgentsTable } from "./schema.ts";

const COST_KEYS = ["input", "output", "cacheRead", "cacheWrite"] as const;
const SCORE_SOURCE_TEXT = `one of ${SCORE_SOURCES.join(", ")}`;
const TRAIT_SOURCE_TEXT = `one of ${TRAIT_SOURCES.join(", ")}`;
const TIER_TEXT = `one of ${MODEL_TIERS.join(", ")}`;

const isBoolean = (v: unknown): v is boolean => typeof v === "boolean";
const isTier = (v: unknown): v is (typeof MODEL_TIERS)[number] => isOneOf(MODEL_TIERS, v);
const isScoreSource = (v: unknown): v is ScoreSource => isOneOf(SCORE_SOURCES, v);
const isTraitSource = (v: unknown): v is TraitSource => isOneOf(TRAIT_SOURCES, v);

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function corrupt(owner: string, issues: readonly PoolIssue[]): Error {
  const detail = issues.map((i) => `${i.path}: ${i.message}`).join("; ");
  return new Error(`corrupt ${owner}: ${detail}`);
}

/** Reads an optional field: absent gives `undefined`, a wrong value is reported. */
function optional<T>(
  c: IssueCollector,
  raw: Obj,
  key: string,
  check: (v: unknown) => v is T,
  expected: string,
): T | undefined {
  const v = raw[key];
  if (v === undefined) return undefined;
  if (check(v)) return v;
  c.at(key, `must be ${expected}`);
  return undefined;
}

function parseCheck(c: IssueCollector, raw: unknown): CheckResult | undefined {
  if (!isObject(raw)) {
    c.at("lastCheck", "must be an object");
    return undefined;
  }
  const at = typeof raw.at === "string" ? new Date(raw.at) : undefined;
  if (at === undefined || Number.isNaN(at.getTime())) c.at("lastCheck.at", "must be an ISO date");
  if (raw.ok === true) return at === undefined ? undefined : { ok: true, at };
  if (raw.ok !== false) {
    c.at("lastCheck.ok", "must be a boolean");
    return undefined;
  }
  const code = isOneOf(CHECK_FAILURE_CODES, raw.code) ? raw.code : undefined;
  if (code === undefined) c.at("lastCheck.code", "is not a known failure code");
  if (typeof raw.message !== "string") c.at("lastCheck.message", "must be a string");
  if (at === undefined || code === undefined || typeof raw.message !== "string") return undefined;
  return { ok: false, at, code, message: raw.message };
}

/** Parses a stored agent row; throws `corrupt agent <id>: …` on any defect. */
export function parseStoredAgent(row: AgentsTable): WorkerAgent {
  const c = new IssueCollector();
  const id = parseId("agent", row.id);
  if (!id.ok) c.at("id", "must be a valid agent id");
  if (!nonEmpty(row.command)) c.at("command", "must be a non-empty string");
  const args = parseJson(row.args);
  if (!isStringArray(args)) c.at("args", "must be an array of strings");
  const skillDelivery = row.skill_delivery;
  if (!isOneOf(SKILL_DELIVERIES, skillDelivery)) {
    c.at("skillDelivery", `must be one of ${SKILL_DELIVERIES.join(", ")}`);
  }
  if (!isPositiveInteger(row.session_limit)) {
    c.at("sessionLimit", "must be an integer of at least 1");
  }
  if (row.enabled !== 0 && row.enabled !== 1) c.at("enabled", "must be 0 or 1");
  const lastCheck = row.last_check === null ? undefined : parseCheck(c, parseJson(row.last_check));
  if (
    c.issues.length > 0 ||
    !id.ok ||
    !isStringArray(args) ||
    !isOneOf(SKILL_DELIVERIES, skillDelivery)
  ) {
    throw corrupt(`agent ${row.id}`, c.issues);
  }
  return omitUndefined({
    id: id.value,
    command: row.command,
    args,
    skillDelivery,
    sessionLimit: row.session_limit,
    enabled: row.enabled === 1,
    lastCheck,
  });
}

function parseCost(c: IssueCollector, raw: unknown): ModelCost {
  const cost: Partial<Record<(typeof COST_KEYS)[number], number>> = {};
  if (!isObject(raw)) {
    c.at("cost", "must be an object");
    return cost;
  }
  for (const key of COST_KEYS) {
    const v = raw[key];
    if (v === undefined) continue;
    if (isNonNegativeNumber(v)) cost[key] = v;
    else c.at(`cost.${key}`, "must be a non-negative number");
  }
  return cost;
}

function parseScores(c: IssueCollector, raw: unknown): Partial<Record<Scored, number>> | undefined {
  if (!isObject(raw)) {
    c.at("scores", "must be an object");
    return undefined;
  }
  const scores: Partial<Record<Scored, number>> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!isOneOf(SCORED, key)) c.at(`scores.${key}`, "is not a capability tag or operating trait");
    else if (!isScore(value)) c.at(`scores.${key}`, "must be a number from 0 to 1");
    else scores[key] = value;
  }
  return scores;
}

/** Parses a stored model row; throws `corrupt model <agent>/<model>: …` on any defect. */
export function parseStoredModel(row: AgentModelsTable): WorkerModel {
  const owner = `model ${row.agent_id}/${row.model_id}`;
  const agentId = parseId("agent", row.agent_id);
  if (!agentId.ok) throw corrupt(owner, [{ path: "agentId", message: "must be a valid agent id" }]);
  const ref: ModelRef = { agentId: agentId.value, modelId: row.model_id };
  const raw = parseJson(row.data);
  if (!isObject(raw)) throw corrupt(owner, [{ path: "data", message: "must be an object" }]);
  const c = new IssueCollector();
  const { enabled, available, thinkingLevels } = raw;
  if (!isBoolean(enabled)) c.at("enabled", "must be a boolean");
  if (!isBoolean(available)) c.at("available", "must be a boolean");
  if (!isStringArray(thinkingLevels)) c.at("thinkingLevels", "must be an array of strings");
  const cost = parseCost(c, raw.cost);
  const tier = optional(c, raw, "tier", isTier, TIER_TEXT);
  const tierSource = optional(c, raw, "tierSource", isScoreSource, SCORE_SOURCE_TEXT);
  const scores = raw.scores === undefined ? undefined : parseScores(c, raw.scores);
  const scoresSource = optional(c, raw, "scoresSource", isScoreSource, SCORE_SOURCE_TEXT);
  const breaksCache = optional(c, raw, "breaksCache", isBoolean, "a boolean");
  const breaksCacheSource = optional(c, raw, "breaksCacheSource", isTraitSource, TRAIT_SOURCE_TEXT);
  const sessionLimit = optional(
    c,
    raw,
    "sessionLimit",
    isPositiveInteger,
    "an integer of at least 1",
  );
  if (
    c.issues.length > 0 ||
    !isBoolean(enabled) ||
    !isBoolean(available) ||
    !isStringArray(thinkingLevels)
  ) {
    throw corrupt(owner, c.issues);
  }
  return omitUndefined({
    ref,
    enabled,
    available,
    thinkingLevels,
    cost,
    tier,
    tierSource,
    scores,
    scoresSource,
    breaksCache,
    breaksCacheSource,
    sessionLimit,
  });
}
