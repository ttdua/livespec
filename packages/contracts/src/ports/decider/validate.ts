import { domainError, type DomainError } from "../../kernel/errors.ts";
import { parseId } from "../../kernel/ids.ts";
import { isRecord } from "../../kernel/guards.ts";
import { err, ok, type Result } from "../../kernel/result.ts";
import { sameModel } from "../../kernel/records.ts";
import {
  BUILD_MODES,
  CAPABILITY_TAGS,
  MODEL_TIERS,
  OPERATING_TRAITS,
  isOneOf,
  type Scored,
} from "../../kernel/values.ts";
import type {
  BuildModeDecision,
  BuildModeRequest,
  EffortDecision,
  EffortDecisionRequest,
  ModelScoring,
  ModelScoringRequest,
  RiskProbabilities,
  SessionDecision,
  SessionDecisionRequest,
} from "./port.ts";

type Invalid = DomainError<"invalid-answer">;

const SCORED: readonly Scored[] = [...CAPABILITY_TAGS, ...OPERATING_TRAITS];

function invalid(what: string): Result<never, Invalid> {
  return err(domainError("invalid-answer", `Decider answer is invalid: ${what}`));
}

function asRecord(value: unknown): Readonly<Record<string, unknown>> | null {
  return isRecord(value) ? value : null;
}

function isComplete(scores: Partial<Record<Scored, number>>): scores is Record<Scored, number> {
  return SCORED.every((key) => scores[key] !== undefined);
}

export function validateSessionDecision(
  req: SessionDecisionRequest,
  answer: unknown,
): Result<SessionDecision, Invalid> {
  const a = asRecord(answer);
  const m = asRecord(a?.["model"]);
  if (a === null || m === null) return invalid("expected an object with a model");
  const agentId = typeof m["agentId"] === "string" ? parseId("agent", m["agentId"]) : null;
  const modelId = m["modelId"];
  const candidate = req.candidates.find(
    (c) =>
      agentId?.ok === true &&
      typeof modelId === "string" &&
      sameModel(c.model, { agentId: agentId.value, modelId }),
  );
  if (candidate === undefined) return invalid("model was not offered");
  const effort = a["effort"];
  if (!isOneOf(req.offeredEfforts, effort)) {
    return invalid("effort was not offered");
  }
  if (typeof a["reason"] !== "string") return invalid("reason must be a string");
  const extras = validateSessionExtras(req, a);
  if (!extras.ok) return extras;
  return ok({ model: candidate.model, effort, reason: a["reason"], ...extras.value });
}

type SessionExtras = Pick<
  SessionDecision,
  "tier" | "tierProbabilities" | "modelProbabilities" | "effortProbabilities" | "riskProbabilities"
>;

const RISK_QUESTIONS = ["irreversible", "security"] as const;

function validateSessionExtras(
  req: SessionDecisionRequest,
  a: Readonly<Record<string, unknown>>,
): Result<SessionExtras, Invalid> {
  const extras: { -readonly [K in keyof SessionExtras]: SessionExtras[K] } = {};
  const tier = a["tier"];
  if (tier !== undefined) {
    if (!isOneOf(req.offeredTiers, tier)) return invalid("tier was not offered");
    extras.tier = tier;
  }
  if (a["tierProbabilities"] !== undefined) {
    const p = validateProbabilities(req.offeredTiers, a["tierProbabilities"], "tiers");
    if (!p.ok) return p;
    extras.tierProbabilities = p.value;
  }
  if (a["effortProbabilities"] !== undefined) {
    const p = validateProbabilities(req.offeredEfforts, a["effortProbabilities"], "efforts");
    if (!p.ok) return p;
    extras.effortProbabilities = p.value;
  }
  if (a["riskProbabilities"] !== undefined) {
    const p = validateRiskProbabilities(a["riskProbabilities"]);
    if (!p.ok) return p;
    extras.riskProbabilities = p.value;
  }
  const models = a["modelProbabilities"];
  if (models !== undefined) {
    if (
      !Array.isArray(models) ||
      models.length !== req.candidates.length ||
      !models.every(isProbability)
    ) {
      return invalid("modelProbabilities must hold one value in [0,1] per candidate");
    }
    extras.modelProbabilities = [...models];
  }
  return ok(extras);
}

function validateRiskProbabilities(input: unknown): Result<RiskProbabilities, Invalid> {
  const raw = asRecord(input);
  if (raw === null) return invalid("riskProbabilities must be an object");
  const copy: { irreversible?: number; security?: number } = {};
  for (const key of Object.keys(raw)) {
    if (!isOneOf(RISK_QUESTIONS, key)) return invalid(`risk question ${key} is unknown`);
    const v = raw[key];
    if (!isProbability(v)) return invalid(`risk probability ${key} must be in [0,1]`);
    copy[key] = v;
  }
  return ok(copy);
}

function isProbability(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1;
}

export function validateEffortDecision(
  req: EffortDecisionRequest,
  answer: unknown,
): Result<EffortDecision, Invalid> {
  const a = asRecord(answer);
  if (a === null) return invalid("expected an object");
  const effort = a["effort"];
  if (!isOneOf(req.offeredEfforts, effort)) return invalid("effort was not offered");
  if (typeof a["reason"] !== "string") return invalid("reason must be a string");
  const extras = validateEffortExtras(req, a);
  if (!extras.ok) return extras;
  return ok({ effort, reason: a["reason"], ...extras.value });
}

type EffortExtras = Pick<EffortDecision, "probabilities" | "riskProbabilities">;

function validateEffortExtras(
  req: EffortDecisionRequest,
  a: Readonly<Record<string, unknown>>,
): Result<EffortExtras, Invalid> {
  const extras: { -readonly [K in keyof EffortExtras]: EffortExtras[K] } = {};
  if (a["probabilities"] !== undefined) {
    const p = validateProbabilities(req.offeredEfforts, a["probabilities"], "efforts");
    if (!p.ok) return p;
    extras.probabilities = p.value;
  }
  if (a["riskProbabilities"] !== undefined) {
    const p = validateRiskProbabilities(a["riskProbabilities"]);
    if (!p.ok) return p;
    extras.riskProbabilities = p.value;
  }
  return ok(extras);
}

function validateProbabilities<K extends string>(
  offered: readonly K[],
  input: unknown,
  noun: string,
): Result<Partial<Record<K, number>>, Invalid> {
  const raw = asRecord(input);
  if (raw === null) return invalid("probabilities must be an object");
  const keys = Object.keys(raw);
  if (keys.length !== offered.length || !offered.every((k) => keys.includes(k))) {
    return invalid(`probabilities must name exactly the offered ${noun}`);
  }
  const copy: Partial<Record<K, number>> = {};
  for (const key of offered) {
    const v = raw[key];
    if (!isProbability(v)) return invalid(`probability ${key} must be in [0,1]`);
    copy[key] = v;
  }
  return ok(copy);
}

export function validateBuildModeDecision(
  _req: BuildModeRequest,
  answer: unknown,
): Result<BuildModeDecision, Invalid> {
  const a = asRecord(answer);
  if (a === null) return invalid("expected an object");
  const buildMode = a["buildMode"];
  if (!isOneOf(BUILD_MODES, buildMode)) return invalid("unknown build mode");
  if (typeof a["reason"] !== "string") return invalid("reason must be a string");
  return ok({ buildMode, reason: a["reason"] });
}

export function validateModelScoring(
  _req: ModelScoringRequest,
  answer: unknown,
): Result<ModelScoring, Invalid> {
  const a = asRecord(answer);
  const raw = asRecord(a?.["scores"]);
  if (a === null || raw === null) return invalid("expected an object with scores");
  const tier = a["tier"];
  if (!isOneOf(MODEL_TIERS, tier)) return invalid("unknown tier");
  const scores: Partial<Record<Scored, number>> = {};
  for (const key of SCORED) {
    const v = raw[key];
    if (typeof v !== "number" || !(v >= 0 && v <= 1))
      return invalid(`score ${key} must be in [0,1]`);
    scores[key] = v;
  }
  if (!isComplete(scores)) return invalid("scores must cover every capability and trait");
  const breaks = a["effortChangeBreaksCache"];
  if (breaks !== undefined && typeof breaks !== "boolean") {
    return invalid("effortChangeBreaksCache must be a boolean when present");
  }
  if (typeof a["reason"] !== "string") return invalid("reason must be a string");
  return ok({
    tier,
    scores,
    ...(breaks === undefined ? {} : { effortChangeBreaksCache: breaks }),
    reason: a["reason"],
  });
}
