import type { Difficulty, ModelRef, ModelTier, PhaseKind, Scored } from "@livespec/contracts";

export type ReviewerPersona = "security" | "performance" | "ui";

/** First fix round that is a retry; round 1 is the first build. */
export const RETRY_FROM_ROUND = 2;

export type ShapingWork = {
  readonly kind: "shaping";
  readonly sourceTags?: readonly Scored[];
  readonly risky?: boolean;
};

export type MainWork = {
  readonly kind: "main";
  readonly phase: PhaseKind;
  readonly areas: readonly Scored[];
  readonly ui: boolean;
  readonly risky?: boolean;
};

export type ScoutWork = {
  readonly kind: "scout";
  readonly risky?: boolean;
};

export type ImplementerWork = {
  readonly kind: "implementer";
  readonly difficulty: Difficulty;
  readonly tags: readonly Scored[];
  readonly files: readonly string[];
  /** The unit's round number: 1 is the first build. */
  readonly fixRound: number;
  /** Tier the implementer used in fix rounds 1–3. */
  readonly previousTier?: ModelTier;
  readonly risky?: boolean;
};

export type ReviewerWork = {
  readonly kind: "reviewer";
  readonly persona?: ReviewerPersona;
  readonly implementerModel?: ModelRef;
  readonly risky?: boolean;
};

export type VerifierWork = {
  readonly kind: "verifier";
  readonly implementerModel?: ModelRef;
  readonly risky?: boolean;
};

export type Work =
  ShapingWork | MainWork | ScoutWork | ImplementerWork | ReviewerWork | VerifierWork;
