import {
  CAPABILITY_TAGS,
  OPERATING_TRAITS,
  idOf,
  type AgentId,
  type ModelRef,
  type ModelTier,
  type Scored,
} from "@livespec/contracts";

export const PI_AI_AGENT_ID: AgentId = idOf("agent", "pi-ai");

export const SCORED: readonly Scored[] = [...CAPABILITY_TAGS, ...OPERATING_TRAITS];

export const SKILL_DELIVERIES = ["flag", "project-dir", "inline"] as const;
export type SkillDelivery = (typeof SKILL_DELIVERIES)[number];

export const CHECK_FAILURE_CODES = ["start-failed", "timeout", "protocol-error"] as const;
export type CheckFailureCode = (typeof CHECK_FAILURE_CODES)[number];

export type CheckResult =
  | { readonly ok: true; readonly at: Date }
  | {
      readonly ok: false;
      readonly at: Date;
      readonly code: CheckFailureCode;
      readonly message: string;
    };

export type WorkerAgent = Readonly<{
  id: AgentId;
  command: string;
  args: readonly string[];
  skillDelivery: SkillDelivery;
  sessionLimit: number;
  enabled: boolean;
  lastCheck?: CheckResult;
}>;

export type NewAgentInput = {
  readonly id: string;
  readonly command: string;
  /** Untrusted input: validated to be an array of strings. */
  readonly args?: unknown;
  readonly skillDelivery: string;
  readonly sessionLimit: number;
  readonly enabled?: boolean;
};

export type AgentPatch = {
  readonly command?: string;
  /** Untrusted input: validated to be an array of strings. */
  readonly args?: unknown;
  readonly skillDelivery?: string;
  readonly sessionLimit?: number;
  readonly enabled?: boolean;
};

/** USD per million tokens. */
export type ModelCost = Readonly<{
  input?: number;
  output?: number;
  cacheRead?: number;
  cacheWrite?: number;
}>;

export const TRAIT_SOURCES = ["seed", "decider", "measured", "user"] as const;
export type TraitSource = (typeof TRAIT_SOURCES)[number];
export const SCORE_SOURCES = ["decider", "user"] as const;
export type ScoreSource = (typeof SCORE_SOURCES)[number];

export type WorkerModel = Readonly<{
  ref: ModelRef;
  enabled: boolean;
  available: boolean;
  thinkingLevels: readonly string[];
  tier?: ModelTier;
  tierSource?: ScoreSource;
  scores?: Readonly<Partial<Record<Scored, number>>>;
  scoresSource?: ScoreSource;
  cost: ModelCost;
  breaksCache?: boolean;
  breaksCacheSource?: TraitSource;
  sessionLimit?: number;
}>;

/** `null` clears the field; `scores` merge per key; `cost` replaces the whole cost. */
export type ModelPatch = {
  readonly tier?: ModelTier | null;
  readonly scores?: Partial<Record<Scored, number>>;
  readonly cost?: ModelCost;
  readonly breaksCache?: boolean | null;
  readonly sessionLimit?: number | null;
  readonly enabled?: boolean;
};

export type OrchestratorModel = Readonly<{ ref: ModelRef; notes: string }>;

export type RegistryEntry = Readonly<{
  provider: string;
  id: string;
  cost?: ModelCost;
  supportsMidConvoEffort?: boolean;
}>;

/** Looks up `provider/id`; splits on the first `/` only. */
export type ModelRegistry = {
  lookup(providerSlashId: string): RegistryEntry | undefined;
};

export type ProbeReport = Readonly<{
  models: readonly { id: string; thinkingLevels: readonly string[] }[];
}>;
