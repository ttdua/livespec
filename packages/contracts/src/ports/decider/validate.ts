import { domainError, type DomainError } from "../../kernel/errors.ts";
import { err, ok, type Result } from "../../kernel/result.ts";
import { sameModel, type ModelRef } from "../../kernel/records.ts";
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
  SessionDecision,
  SessionDecisionRequest,
} from "./port.ts";

type Invalid = DomainError<"invalid-answer">;
type Fields = Record<string, unknown>;

const SCORED: readonly Scored[] = [...CAPABILITY_TAGS, ...OPERATING_TRAITS];

function invalid(what: string): Result<never, Invalid> {
  return err(domainError("invalid-answer", `Decider answer is invalid: ${what}`));
}

function asRecord(value: unknown): Fields | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Fields)
    : null;
}

function effortIn(offered: readonly string[], value: unknown): boolean {
  return typeof value === "string" && offered.includes(value);
}

export function validateSessionDecision(
  req: SessionDecisionRequest,
  answer: unknown,
): Result<SessionDecision, Invalid> {
  const a = asRecord(answer);
  const m = asRecord(a?.["model"]);
  if (a === null || m === null) return invalid("expected an object with a model");
  const candidate = req.candidates.find(
    (c) =>
      typeof m["agentId"] === "string" &&
      typeof m["modelId"] === "string" &&
      sameModel(c.model, { agentId: m["agentId"] as ModelRef["agentId"], modelId: m["modelId"] }),
  );
  if (candidate === undefined) return invalid("model was not offered");
  const effort = a["effort"];
  if (!effortIn(req.offeredEfforts, effort) || !isOneOf(req.offeredEfforts, effort)) {
    return invalid("effort was not offered");
  }
  if (typeof a["reason"] !== "string") return invalid("reason must be a string");
  return ok({ model: candidate.model, effort, reason: a["reason"] });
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
  return ok({ effort, reason: a["reason"] });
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
  const scores = {} as Record<Scored, number>;
  for (const key of SCORED) {
    const v = raw[key];
    if (typeof v !== "number" || !(v >= 0 && v <= 1))
      return invalid(`score ${key} must be in [0,1]`);
    scores[key] = v;
  }
  const cache = a["effortChangeKeepsCache"];
  if (cache !== true && cache !== false && cache !== "unknown") {
    return invalid('effortChangeKeepsCache must be a boolean or "unknown"');
  }
  if (typeof a["reason"] !== "string") return invalid("reason must be a string");
  return ok({ tier, scores, effortChangeKeepsCache: cache, reason: a["reason"] });
}
