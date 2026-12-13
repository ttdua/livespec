import type { Async } from "../../kernel/result.ts";
import type { ModelRef } from "../../kernel/records.ts";
import type { SessionId, UnitId } from "../../kernel/ids.ts";
import type {
  BuildMode,
  Difficulty,
  Effort,
  ModelTier,
  PhaseKind,
  ProjectMode,
  Scored,
  SessionRole,
  TagNeed,
} from "../../kernel/values.ts";

export type DeciderErrorCode = "timeout" | "unavailable" | "invalid-answer";

export type ModelCandidate = {
  readonly model: ModelRef;
  readonly tier: ModelTier;
  readonly scores: Readonly<Partial<Record<Scored, number>>>;
  readonly costPerMTokens?: number;
};

export type SessionDecisionRequest = {
  readonly requestId: string;
  readonly role: SessionRole;
  readonly phaseKind?: PhaseKind;
  readonly needs: readonly TagNeed[];
  readonly mode: ProjectMode;
  readonly frontierAllowed: boolean;
  readonly attempt: number;
  readonly triedModels: readonly ModelRef[];
  readonly implementerModel?: ModelRef;
  readonly candidates: readonly ModelCandidate[];
  readonly offeredEfforts: readonly Effort[];
  readonly offeredTiers: readonly ModelTier[];
  readonly context?: string;
};

export type SessionDecision = {
  readonly model: ModelRef;
  readonly effort: Effort;
  readonly reason: string;
  readonly tier?: ModelTier;
  readonly tierProbabilities?: Readonly<Partial<Record<ModelTier, number>>>;
  /** Aligned with `request.candidates`. */
  readonly modelProbabilities?: readonly number[];
  readonly effortProbabilities?: Readonly<Partial<Record<Effort, number>>>;
};

export type EffortDecisionRequest = {
  readonly requestId: string;
  readonly sessionId: SessionId;
  readonly currentEffort: Effort;
  readonly offeredEfforts: readonly Effort[];
  readonly context: string;
};

export type EffortDecision = {
  readonly effort: Effort;
  readonly reason: string;
  readonly probabilities?: Readonly<Partial<Record<Effort, number>>>;
};

export type BuildModeRequest = {
  readonly requestId: string;
  readonly unitId: UnitId;
  readonly difficulty: Difficulty;
  readonly tags: readonly string[];
  readonly unitCount: number;
  readonly mainModel: ModelRef;
  readonly mainContextUsage: number;
  readonly mainFit?: number;
};

export type BuildModeDecision = {
  readonly buildMode: BuildMode;
  readonly reason: string;
};

export type ModelScoringRequest = {
  readonly requestId: string;
  readonly model: ModelRef;
  readonly description?: string;
  readonly contextWindow?: number;
  readonly notes?: string;
  readonly observed?: Readonly<Record<string, number>>;
};

export type ModelScoring = {
  readonly tier: ModelTier;
  readonly scores: Readonly<Record<Scored, number>>;
  readonly effortChangeBreaksCache?: boolean;
  readonly reason: string;
};

/** Asks the decider (Jev) for judgement calls. Fake: `ScriptedDecider`. */
export interface DeciderPort {
  decideSession(r: SessionDecisionRequest): Async<SessionDecision, DeciderErrorCode>;
  decideEffort(r: EffortDecisionRequest): Async<EffortDecision, DeciderErrorCode>;
  decideBuildMode(r: BuildModeRequest): Async<BuildModeDecision, DeciderErrorCode>;
  scoreModel(r: ModelScoringRequest): Async<ModelScoring, DeciderErrorCode>;
}
