import type { Async } from "../../kernel/result.ts";
import type { ModelRef } from "../../kernel/records.ts";
import type { SessionId, UnitId } from "../../kernel/ids.ts";
import type { EffortTriggerKind } from "../../kernel/triggers.ts";
import type {
  BuildMode,
  Difficulty,
  Effort,
  ModelTier,
  PhaseKind,
  Priority,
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
  readonly scoresSource?: "user" | "decider";
  readonly efforts?: readonly Effort[];
};

export type Size = "small" | "medium" | "large";

/** Most files a work facts record carries; the rest are dropped. */
export const MAX_FACT_FILES = 50;

/** Most timeline events a re-decision carries; the latest win. */
export const TIMELINE_MAX_EVENTS = 20;

/** Longest Input text kept on a timeline event; the rest is cut. */
export const TIMELINE_INPUT_MAX_CHARS = 500;

/** Most agent turns a re-decision carries; the latest win. */
export const TIMELINE_MAX_TURNS = 5;

/** Longest report text kept on a turn event; the rest is cut. */
export const TIMELINE_REPORT_MAX_CHARS = 300;

/** How an agent turn stands: still going, or how it ended. */
export type TurnState = "running" | "completed" | "interrupted" | "failed";

export type WorkFacts = {
  readonly difficulty?: Difficulty;
  readonly files?: readonly string[];
  readonly fixRound?: number;
  readonly persona?: "security" | "ui";
  readonly risky?: boolean;
  readonly priority?: Priority;
};

export type WorkBrief = (
  | {
      kind: "change-main";
      name?: string;
      summary?: string;
      references?: readonly string[];
      notes?: readonly string[];
    }
  | {
      kind: "shaping";
      title?: string;
      sources?: readonly { title: string; body: string }[];
      related?: readonly string[];
    }
  | {
      kind: "implementer";
      title?: string;
      description?: string;
      acceptance?: readonly string[];
      files?: readonly string[];
      lastFailure?: string;
    }
  | {
      kind: "reviewer";
      persona?: "security" | "ui";
      diff?: { files: Size; lines: Size };
      summary?: string;
    }
  | { kind: "verifier"; target?: string; scope?: string }
  | { kind: "scout"; question?: string; scope?: string }
) & { readonly truncated?: true };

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
  readonly brief?: WorkBrief;
  readonly facts?: WorkFacts;
};

/** Probability per risk question; keys among `irreversible` and `security`. */
export type RiskProbabilities = Readonly<{ irreversible?: number; security?: number }>;

export type SessionDecision = {
  readonly model: ModelRef;
  readonly effort: Effort;
  readonly reason: string;
  readonly tier?: ModelTier;
  readonly tierProbabilities?: Readonly<Partial<Record<ModelTier, number>>>;
  /** Aligned with `request.candidates`. */
  readonly modelProbabilities?: readonly number[];
  readonly effortProbabilities?: Readonly<Partial<Record<Effort, number>>>;
  readonly riskProbabilities?: RiskProbabilities;
};

export type TimelineEvent = { readonly at: Date } & (
  | {
      readonly type: "decided";
      readonly creation: true;
      readonly tier?: ModelTier;
      readonly level: Effort;
    }
  | {
      readonly type: "decided";
      readonly creation: false;
      readonly level: Effort;
      readonly triggerKinds: readonly EffortTriggerKind[];
    }
  | { readonly type: "attempt"; readonly round: number; readonly outcome: "green" | "red" }
  | { readonly type: "review"; readonly round: number; readonly findings: number }
  | { readonly type: "input"; readonly inputClass: string; readonly text: string }
  | {
      readonly type: "turn";
      readonly state: TurnState;
      readonly toolCalls: number;
      readonly failedToolCalls: number;
      readonly text?: string;
    }
);

export type TimelineEvents = {
  readonly events: readonly TimelineEvent[];
  readonly truncated: boolean;
};

export type EffortDecisionRequest = {
  readonly requestId: string;
  readonly sessionId: SessionId;
  readonly currentEffort: Effort;
  readonly offeredEfforts: readonly Effort[];
  readonly context: string;
  readonly role?: SessionRole;
  readonly phaseKind?: PhaseKind;
  readonly brief?: WorkBrief;
  readonly facts?: WorkFacts;
  readonly events?: TimelineEvents;
  readonly timeline?: TimelineEvents;
};

export type EffortDecision = {
  readonly effort: Effort;
  readonly reason: string;
  readonly probabilities?: Readonly<Partial<Record<Effort, number>>>;
  readonly riskProbabilities?: RiskProbabilities;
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
