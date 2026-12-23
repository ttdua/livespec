import {
  BUILD_MODES,
  CAPABILITY_TAGS,
  MAX_FACT_FILES,
  MODEL_TIERS,
  OPERATING_TRAITS,
  validateBuildModeDecision,
  validateEffortDecision,
  validateModelScoring,
  validateSessionDecision,
  type BuildModeDecision,
  type BuildModeRequest,
  type Effort,
  type EffortDecision,
  type EffortDecisionRequest,
  type ModelTier,
  type ModelScoring,
  type ModelScoringRequest,
  type Result,
  type RiskProbabilities,
  type SessionDecision,
  type SessionDecisionRequest,
  type TimelineEvents,
  type WorkFacts,
} from "@livespec/contracts";
import { RISK_SIGNAL_MEANINGS, knownSignals } from "@livespec/decider";
import { inUnit, invalid, type Answers, type Invalid } from "./answers.ts";
import { decodeDeciderContext } from "./context.ts";
import { candidateState, modelId } from "./candidate-facts.ts";
import { modelQuestion, type ModelQuestion } from "./model-question.ts";
import { offerableEfforts } from "./offered.ts";
import { recordOrNull } from "./record-or-null.ts";
import { SESSION_RUBRIC, type Instruction, type Level, type RiskQuestion } from "./rubric.ts";
import { readLevels } from "./score-answer.ts";

export type WireKind = "session" | "effort" | "build-mode" | "scoring";

type Kinds = {
  session: { request: SessionDecisionRequest; decision: SessionDecision };
  effort: { request: EffortDecisionRequest; decision: EffortDecision };
  "build-mode": { request: BuildModeRequest; decision: BuildModeDecision };
  scoring: { request: ModelScoringRequest; decision: ModelScoring };
};

export type ChoiceQuestion = {
  readonly type: "choice";
  readonly instructions: string;
  readonly criteria: Readonly<Record<string, string>>;
};
export type NoulQuestion = {
  readonly type: "noul";
  readonly instructions: string;
  readonly criteria: { readonly true: string; readonly false: string };
};
export type ScoreQuestion = {
  readonly type: "score";
  readonly instructions: Instruction;
  readonly criteria: readonly Level[];
};
export type Question = ChoiceQuestion | ModelQuestion | NoulQuestion | ScoreQuestion;

export type WireRequest = {
  readonly state: Readonly<Record<string, unknown>>;
  readonly questions: Readonly<Record<string, Question>>;
};

const REASON = "System One answer";

function choice(instructions: string, options: readonly string[], what: string): ChoiceQuestion {
  return {
    type: "choice",
    instructions,
    criteria: Object.fromEntries(options.map((o) => [o, `${what}: ${o}`])),
  };
}

function noul(instructions: string, tag: string): NoulQuestion {
  return {
    type: "noul",
    instructions,
    criteria: { true: `${tag} applies`, false: `${tag} does not apply` },
  };
}

const RISK_QUESTIONS = ["irreversible", "security"] as const satisfies readonly RiskQuestion[];

/** Known signal names with their meanings; unknown names never reach the decider. */
function riskSignalState(names: readonly string[]) {
  return knownSignals(names).map((signal) => ({ signal, means: RISK_SIGNAL_MEANINGS[signal] }));
}

function riskQuestions(): Record<string, Question> {
  return Object.fromEntries(
    RISK_QUESTIONS.map((key) => {
      const { instructions, criteria } = SESSION_RUBRIC.risks[key];
      return [`risk:${key}`, { type: "noul", instructions, criteria } satisfies NoulQuestion];
    }),
  );
}

const inOrder = <T extends string>(offered: readonly T[], order: readonly T[]): readonly T[] =>
  order.filter((level) => offered.includes(level));

/** The levels a Score question asks, in rank order; the answer maps indices back to these. */
function tierLevels(r: SessionDecisionRequest): readonly ModelTier[] {
  return inOrder(r.offeredTiers, MODEL_TIERS);
}

const EFFORT_RANK = ["low", "medium", "high", "xhigh"] as const;

function effortLevels(r: {
  readonly offeredEfforts: readonly Effort[];
}): readonly (typeof EFFORT_RANK)[number][] {
  const offered = offerableEfforts(r.offeredEfforts);
  return EFFORT_RANK.filter((e) => offered.includes(e));
}

function fixRoundWords(round: number): string {
  if (round <= 1) return "first attempt";
  return round === 2 ? "retry after one failure" : "retry after several failures";
}

function factsState(facts: WorkFacts | undefined) {
  return {
    difficulty: facts?.difficulty ?? null,
    files: facts?.files === undefined ? null : facts.files.slice(0, MAX_FACT_FILES),
    fixRound: facts?.fixRound === undefined ? null : fixRoundWords(facts.fixRound),
    persona: facts?.persona ?? null,
    risky: facts?.risky ?? null,
    priority: facts?.priority ?? null,
  };
}

const EMPTY_TIMELINE = { events: [], truncated: false } as const;

function timelineState(t: TimelineEvents | undefined) {
  if (t === undefined) return EMPTY_TIMELINE;
  return {
    events: t.events.map((e) => ({ ...e, at: e.at.toISOString() })),
    truncated: t.truncated,
  };
}

/** The effort Score question, shared by creation and re-decision; absent below two levels. */
function effortQuestion(r: {
  readonly offeredEfforts: readonly Effort[];
}): Record<string, Question> {
  const efforts = effortLevels(r);
  if (efforts.length < 2) return {};
  const question: ScoreQuestion = {
    type: "score",
    instructions: SESSION_RUBRIC.effortInstruction,
    criteria: efforts.map((e) => SESSION_RUBRIC.efforts[e]),
  };
  return { effort: question };
}

function scoreQuestions(r: SessionDecisionRequest): Record<string, Question> {
  const tiers = tierLevels(r);
  return {
    ...(tiers.length < 2
      ? {}
      : {
          tier: {
            type: "score",
            instructions: SESSION_RUBRIC.tierInstruction,
            criteria: tiers.map((t) => SESSION_RUBRIC.tiers[t]),
          } satisfies ScoreQuestion,
        }),
    model: modelQuestion(r),
    ...effortQuestion(r),
    ...riskQuestions(),
  };
}

function sessionWire(r: SessionDecisionRequest): WireRequest {
  const context = decodeDeciderContext(r.context);
  return {
    state: {
      workProfile: { role: r.role, phaseKind: r.phaseKind ?? null, needs: r.needs },
      work: r.brief ?? null,
      facts: factsState(r.facts),
      mode: r.mode,
      frontierAllowed: r.frontierAllowed,
      attempt: r.attempt,
      triedModels: r.triedModels.map(modelId),
      implementerModel: r.implementerModel === undefined ? null : modelId(r.implementerModel),
      candidates: r.candidates.map((c) => candidateState(c, r.needs)),
      tags: SESSION_RUBRIC.tags,
      riskSignals: riskSignalState(context.riskSignals),
      reviewerIndependence: context.reviewerIndependence,
      timeline: EMPTY_TIMELINE,
      triggers: [],
    },
    questions: scoreQuestions(r),
  };
}

function effortWire(r: EffortDecisionRequest): WireRequest {
  const context = decodeDeciderContext(r.context);
  return {
    state: {
      workProfile: r.role === undefined ? null : { role: r.role, phaseKind: r.phaseKind ?? null },
      work: r.brief ?? null,
      facts: r.facts === undefined ? null : factsState(r.facts),
      riskSignals: riskSignalState(context.riskSignals),
      timeline: timelineState(r.timeline),
      triggers: context.triggers,
    },
    questions: { ...effortQuestion(r), ...riskQuestions() },
  };
}

function buildModeWire(r: BuildModeRequest): WireRequest {
  return {
    state: {
      unitId: r.unitId,
      difficulty: r.difficulty,
      tags: r.tags,
      unitCount: r.unitCount,
      mainModel: modelId(r.mainModel),
      mainContextUsage: r.mainContextUsage,
      mainFit: r.mainFit ?? null,
    },
    questions: {
      buildMode: choice("How should this unit be built?", BUILD_MODES, "build mode"),
    },
  };
}

const SCORED_KEYS = [...CAPABILITY_TAGS, ...OPERATING_TRAITS];

function scoringWire(r: ModelScoringRequest): WireRequest {
  return {
    state: {
      model: modelId(r.model),
      description: r.description ?? null,
      contextWindow: r.contextWindow ?? null,
      notes: r.notes ?? null,
      observed: r.observed ?? {},
    },
    questions: {
      tier: choice("Which tier does this model belong to?", MODEL_TIERS, "tier"),
      ...Object.fromEntries(
        SCORED_KEYS.map((k) => [k, noul(`Is this model strong at ${k}?`, k)] as const),
      ),
    },
  };
}

type ChoiceAnswer = { choice: string; probabilities?: Record<string, number> };

function readProbabilities(
  value: unknown,
  options: readonly string[],
  key: string,
): Result<Record<string, number>, Invalid> {
  const p = recordOrNull(value);
  if (p === null) return invalid(`${key} probabilities must be an object`);
  const keys = Object.keys(p);
  if (keys.length !== options.length || !options.every((o) => keys.includes(o))) {
    return invalid(`${key} probabilities must name exactly the options`);
  }
  const copy: Record<string, number> = {};
  for (const o of options) {
    const v = p[o];
    if (!inUnit(v)) return invalid(`${key} probability must be in [0,1]`);
    copy[o] = v;
  }
  return { ok: true, value: copy };
}

function readChoice(
  answers: Answers,
  key: string,
  options: readonly string[],
): Result<ChoiceAnswer, Invalid> {
  const a = recordOrNull(answers[key]);
  if (a === null || a["type"] !== "choice") return invalid(`${key} is not a choice`);
  const picked = a["choice"];
  if (typeof picked !== "string" || !options.includes(picked)) {
    return invalid(`${key} choice was not offered`);
  }
  if (a["probabilities"] === undefined) return { ok: true, value: { choice: picked } };
  const p = readProbabilities(a["probabilities"], options, key);
  if (!p.ok) return p;
  return { ok: true, value: { choice: picked, probabilities: p.value } };
}

function readNoul(answers: Answers, key: string): Result<number, Invalid> {
  const a = recordOrNull(answers[key]);
  if (a === null || a["type"] !== "noul") return invalid(`${key} is not a noul`);
  const v = a["noul"];
  if (!inUnit(v)) return invalid(`${key} noul must be in [0,1]`);
  return { ok: true, value: v };
}

/** Absent risk answers are accepted; a present one must be a noul in [0,1]. */
function readRisks(answers: Answers): Result<RiskProbabilities, Invalid> {
  const out: { irreversible?: number; security?: number } = {};
  for (const key of RISK_QUESTIONS) {
    if (answers[`risk:${key}`] === undefined) continue;
    const v = readNoul(answers, `risk:${key}`);
    if (!v.ok) return v;
    out[key] = v.value;
  }
  return { ok: true, value: out };
}

/** The decision field for the answered risks; absent when none was answered. */
function answeredRisks(risks: RiskProbabilities): { riskProbabilities?: RiskProbabilities } {
  return Object.keys(risks).length === 0 ? {} : { riskProbabilities: risks };
}

function sessionFrom(r: SessionDecisionRequest, answers: Answers) {
  const ids = r.candidates.map((c) => modelId(c.model));
  const model = readChoice(answers, "model", ids);
  if (!model.ok) return model;
  const effort = readLevels(answers, "effort", effortLevels(r));
  if (!effort.ok) return effort;
  const tiers = tierLevels(r);
  const tier =
    tiers.length === 0 || (answers["tier"] === undefined && tiers.length !== 1)
      ? undefined
      : readLevels(answers, "tier", tiers);
  if (tier !== undefined && !tier.ok) return tier;
  const risks = readRisks(answers);
  if (!risks.ok) return risks;
  const candidate = r.candidates[ids.indexOf(model.value.choice)];
  if (candidate === undefined) return invalid("model choice was not offered");
  const modelProbabilities = model.value.probabilities;
  return validateSessionDecision(r, {
    model: candidate.model,
    effort: effort.value.choice,
    reason: REASON,
    ...(tier === undefined ? {} : { tier: tier.value.choice }),
    ...(tier === undefined ? {} : { tierProbabilities: tier.value.probabilities }),
    ...(modelProbabilities === undefined
      ? {}
      : { modelProbabilities: ids.map((id) => modelProbabilities[id]) }),
    effortProbabilities: effort.value.probabilities,
    ...answeredRisks(risks.value),
  });
}

function effortFrom(r: EffortDecisionRequest, answers: Answers) {
  const effort = readLevels(answers, "effort", effortLevels(r));
  if (!effort.ok) return effort;
  const risks = readRisks(answers);
  if (!risks.ok) return risks;
  return validateEffortDecision(r, {
    effort: effort.value.choice,
    reason: REASON,
    probabilities: effort.value.probabilities,
    ...answeredRisks(risks.value),
  });
}

function buildModeFrom(r: BuildModeRequest, answers: Answers) {
  const mode = readChoice(answers, "buildMode", BUILD_MODES);
  if (!mode.ok) return mode;
  return validateBuildModeDecision(r, { buildMode: mode.value.choice, reason: REASON });
}

function scoringFrom(r: ModelScoringRequest, answers: Answers) {
  const tier = readChoice(answers, "tier", MODEL_TIERS);
  if (!tier.ok) return tier;
  const scores: Record<string, number> = {};
  for (const key of SCORED_KEYS) {
    const v = readNoul(answers, key);
    if (!v.ok) return v;
    scores[key] = v.value;
  }
  return validateModelScoring(r, { tier: tier.value.choice, scores, reason: REASON });
}

const TO: { [K in WireKind]: (r: Kinds[K]["request"]) => WireRequest } = {
  session: sessionWire,
  effort: effortWire,
  "build-mode": buildModeWire,
  scoring: scoringWire,
};

const FROM: {
  [K in WireKind]: (r: Kinds[K]["request"], a: Answers) => Result<Kinds[K]["decision"], Invalid>;
} = {
  session: sessionFrom,
  effort: effortFrom,
  "build-mode": buildModeFrom,
  scoring: scoringFrom,
};

export function toQuestions<K extends WireKind>(
  kind: K,
  request: Kinds[K]["request"],
): WireRequest {
  return TO[kind](request);
}

export function fromAnswers<K extends WireKind>(
  kind: K,
  request: Kinds[K]["request"],
  answers: unknown,
): Result<Kinds[K]["decision"], Invalid> {
  const record = recordOrNull(answers);
  if (record === null) return invalid("answers must be an object");
  const from: (r: Kinds[K]["request"], a: Answers) => Result<Kinds[K]["decision"], Invalid> =
    FROM[kind];
  return from(request, record);
}
