import type {
  Effort,
  ModelTier,
  ProjectMode,
  TuningCause,
  TuningParameter,
} from "@livespec/contracts";
import type { EffortParameters } from "../effort-params.ts";
import type { DecisionRecord } from "../records.ts";
import type { TierParameters } from "../tier-params.ts";

/** Tolerance for comparing floating-point cuts. */
export const EPS = 1e-9;

export type EffortShares = Readonly<Record<"low" | "medium" | "high" | "xhigh", number>>;
export type TierShares = Readonly<Record<"basic" | "broad" | "deep" | "frontier", number>>;

export type TargetMix =
  | {
      readonly mode: ProjectMode;
      readonly kind: "effort";
      readonly shares: EffortShares;
      readonly setAt: Date;
    }
  | {
      readonly mode: ProjectMode;
      readonly kind: "tier";
      readonly shares: TierShares;
      readonly setAt: Date;
    };

/** A target mix without its instant. */
export type TargetDraft =
  | { readonly mode: ProjectMode; readonly kind: "effort"; readonly shares: EffortShares }
  | { readonly mode: ProjectMode; readonly kind: "tier"; readonly shares: TierShares };

export type TuningPolicy = {
  readonly window: number;
  readonly minWindow: number;
  readonly cooldown: number;
  readonly band: number;
  readonly frontierBand: number;
  readonly anchor: number;
  readonly qualityGap: number;
  readonly roundsGap: number;
  readonly minUnits: number;
  readonly raisedMax: number;
  readonly flipFlopMax: number;
  readonly marginStep: number;
  readonly marginMax: number;
};

/** Only the own fields of one tuned parameter. */
export type TunedValue =
  | { readonly lowMax: number; readonly mediumMax: number; readonly highMax: number }
  | { readonly basicMax?: number; readonly broadMax: number; readonly frontierMin?: number }
  | { readonly lowerMargin: number };

export type TuningState = {
  readonly parameter: TuningParameter;
  readonly mode: ProjectMode;
  readonly lastChangeAt?: Date;
  readonly pending?: { readonly at: Date; readonly reason?: string };
  readonly drift?: { readonly reason: string };
  readonly awaitingCheck?: { readonly entryId: string; readonly at: Date };
  readonly rejectedMargin?: number;
  readonly lastRefused?: string;
};

export type GuardPair = {
  readonly lower: string;
  readonly higher: string;
  readonly lowerGreen?: number;
  readonly higherGreen?: number;
  readonly lowerRounds?: number;
  readonly higherRounds?: number;
  readonly lowerUnits: number;
  readonly higherUnits: number;
};

export type GuardSnapshot = {
  readonly pairs: readonly GuardPair[];
  readonly raisedShare?: number;
};

export type TuningMetrics = {
  readonly distance?: number;
  readonly mix?: Readonly<Record<string, number>>;
  readonly guard?: GuardSnapshot;
  readonly flipFlopShare?: number;
  readonly reason?: string;
};

export type TuningHistoryEntry = {
  readonly id: string;
  readonly parameter: TuningParameter;
  readonly mode: ProjectMode;
  readonly cause: TuningCause;
  readonly applied: boolean;
  readonly from: TunedValue;
  readonly to: TunedValue;
  readonly at: Date;
  readonly metrics: TuningMetrics;
  readonly revertsId?: string;
  readonly line: string;
};

export type QualityGroup<K> = {
  readonly key: K | null;
  readonly units: number;
  readonly firstAttemptGreenRate?: number;
  readonly roundsPerUnit?: number;
  readonly findingsPerUnitReview?: number;
  readonly meanCostNanoUsd?: number;
};

export type QualityReport = {
  readonly byEffort: readonly QualityGroup<Effort>[];
  readonly byTier: readonly QualityGroup<ModelTier>[];
  readonly stuckCount: number;
  readonly cacheLossesByModel: readonly { readonly modelId: string; readonly losses: number }[];
};

export type ModeInput = {
  readonly mode: ProjectMode;
  readonly effort: EffortParameters;
  readonly tier: TierParameters;
  readonly targets: {
    readonly effort: Extract<TargetMix, { kind: "effort" }>;
    readonly tier: Extract<TargetMix, { kind: "tier" }>;
  };
  readonly decisions: readonly DecisionRecord[];
};

export type StepInput = {
  readonly now: Date;
  readonly policy: TuningPolicy;
  readonly seeds: {
    readonly effort: readonly EffortParameters[];
    readonly tier: readonly TierParameters[];
  };
  readonly modes: readonly ModeInput[];
  readonly states: readonly TuningState[];
  readonly awaiting: readonly TuningHistoryEntry[];
  readonly quality?: {
    readonly guard?: QualityReport;
    readonly revert: Readonly<Record<string, QualityReport>>;
  };
  readonly qualityFailed?: boolean;
};

export type StateAction = {
  readonly kind: "pending" | "clear-pending" | "drift" | "refused" | "checked";
  readonly parameter: TuningParameter;
  readonly mode: ProjectMode;
  readonly reason: string;
  readonly key?: string;
  /** Instant of a `pending` record. */
  readonly at?: Date;
  readonly metrics?: TuningMetrics;
};

export type ChangeAction = {
  readonly parameter: TuningParameter;
  readonly mode: ProjectMode;
  readonly to: TunedValue;
  readonly cause: "tune" | "revert";
  readonly revertsId?: string;
  readonly metrics: TuningMetrics;
};

export type StepPlan = {
  readonly records: readonly StateAction[];
  readonly change?: ChangeAction;
  readonly needQuality: boolean;
};

/** The own fields of `parameter` as stored in `stored`. */
export function ownValue(
  parameter: "effort-cuts" | "lower-margin",
  stored: EffortParameters,
): TunedValue;
export function ownValue(parameter: "tier-cuts", stored: TierParameters): TunedValue;
export function ownValue(
  parameter: TuningParameter,
  stored: EffortParameters | TierParameters,
): TunedValue {
  if ("lowMax" in stored) {
    return parameter === "lower-margin"
      ? { lowerMargin: stored.lowerMargin }
      : { lowMax: stored.lowMax, mediumMax: stored.mediumMax, highMax: stored.highMax };
  }
  return {
    ...(stored.basicMax === undefined ? {} : { basicMax: stored.basicMax }),
    broadMax: stored.broadMax,
    ...(stored.frontierMin === undefined ? {} : { frontierMin: stored.frontierMin }),
  };
}

/** Replaces exactly the own keys of `parameter`; an absent tier key in `value` becomes absent. */
export function applyTunedValue(
  parameter: "effort-cuts" | "lower-margin",
  stored: EffortParameters,
  value: TunedValue,
): EffortParameters;
export function applyTunedValue(
  parameter: "tier-cuts",
  stored: TierParameters,
  value: TunedValue,
): TierParameters;
export function applyTunedValue(
  parameter: TuningParameter,
  stored: EffortParameters | TierParameters,
  value: TunedValue,
): EffortParameters | TierParameters {
  if ("lowMax" in stored) {
    if (parameter === "lower-margin" && "lowerMargin" in value) {
      return { ...stored, lowerMargin: value.lowerMargin };
    }
    if (parameter === "effort-cuts" && "lowMax" in value) {
      return {
        ...stored,
        lowMax: value.lowMax,
        mediumMax: value.mediumMax,
        highMax: value.highMax,
      };
    }
    return stored;
  }
  if (parameter === "tier-cuts" && "broadMax" in value) {
    return {
      mode: stored.mode,
      ...(value.basicMax === undefined ? {} : { basicMax: value.basicMax }),
      broadMax: value.broadMax,
      ...(value.frontierMin === undefined ? {} : { frontierMin: value.frontierMin }),
    };
  }
  return stored;
}
