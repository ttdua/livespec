import type {
  ChangeId,
  Effort,
  ModelTier,
  ProjectId,
  ProjectMode,
  RiskProbabilities,
  SessionId,
  SessionRole,
} from "@livespec/contracts";
import type { ModelRule, RiskSignal } from "@livespec/decider";
import type { EffortParameters } from "./effort-params.ts";
import type { EffortTriggerKind } from "./triggers.ts";
import type { TierParameters } from "./tier-params.ts";

/** How the decider path got its tier. */
export type SessionTierRule = "cut" | "answered-tier" | "answered-model" | "tier-up" | "tier-down";

/** The tier part of a session decision record. */
export type SessionTierBlock = {
  readonly offeredTiers: readonly ModelTier[];
  readonly tierProbabilities?: Readonly<Partial<Record<ModelTier, number>>>;
  readonly tierScore?: number;
  readonly cutPoints: TierParameters;
  readonly requested: ModelTier;
  /** Absent when no candidate could be used. */
  readonly used?: ModelTier;
  readonly rule: SessionTierRule | ModelRule;
  readonly modelProbabilities?: readonly number[];
};

/** The risk data an effort decision saw and how it moved the level; stored inside `effort`. */
export type RiskBlock = {
  readonly signals: readonly RiskSignal[];
  readonly probabilities?: RiskProbabilities;
  readonly threshold: number;
  readonly floor?: {
    readonly from: Effort;
    readonly cause: "signal" | "answer" | "signal-and-answer";
  };
};

export type DecisionKind = "session" | "effort" | "build-mode" | "scoring";

export type DecisionRecord = {
  readonly id: string;
  readonly projectId: ProjectId;
  readonly changeId?: ChangeId;
  readonly sessionId?: SessionId;
  readonly kind: DecisionKind;
  /** The project mode the decision was made in; absent for build-mode and scoring records. */
  readonly mode?: ProjectMode;
  /** The session role; set on session records only. */
  readonly role?: SessionRole;
  /** The triggers an effort decision answered, in order; set on effort records only. */
  readonly triggers?: readonly { readonly kind: EffortTriggerKind; readonly id: string }[];
  readonly requestId: string;
  readonly occurredAt: Date;
  /** An entry id or `"rules"`. */
  readonly entry: string;
  readonly failedEntries: readonly string[];
  readonly answer: unknown;
  readonly reason: string;
  readonly tier?: SessionTierBlock;
  readonly answeredBy?: string;
  /** The rubric version a session or effort decision was asked under; absent on older records. */
  readonly rubricVersion?: number;
  /** Length of the brief's JSON, 0 without one; the brief itself is never stored. */
  readonly briefChars?: number;
  readonly effort?: {
    readonly probabilities?: Readonly<Partial<Record<Effort, number>>>;
    readonly score?: number;
    readonly params: EffortParameters;
    readonly level: Effort;
    readonly noop: boolean;
    readonly risk?: RiskBlock;
  };
};
