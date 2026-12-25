export const PHASE_KINDS = ["specify", "plan", "build", "review", "ship"] as const;
export type PhaseKind = (typeof PHASE_KINDS)[number];

export const CHANGE_STATUSES = [
  "waiting-for-you",
  "blocked",
  "paused",
  "running",
  "waiting-external",
  "queued",
  "ready",
  "done",
  "abandoned",
] as const;
export type ChangeStatus = (typeof CHANGE_STATUSES)[number];

export const UNIT_STATUSES = ["blocked", "ready", "running", "stuck", "done", "reopened"] as const;
export type UnitStatus = (typeof UNIT_STATUSES)[number];

export const PRIORITIES = ["urgent", "high", "normal", "low"] as const;
export type Priority = (typeof PRIORITIES)[number];

export const REQUEST_KINDS = [
  "shaping-review",
  "define-gate",
  "plan-gate",
  "question",
  "stuck",
  "amendment",
  "new-dependency",
  "scope-decision",
  "ship-gate",
] as const;
export type RequestKind = (typeof REQUEST_KINDS)[number];

export const SESSION_ROLES = [
  "orchestrator",
  "shaping",
  "main",
  "scout",
  "implementer",
  "reviewer",
  "verifier",
] as const;
export type SessionRole = (typeof SESSION_ROLES)[number];

export const DIFFICULTIES = ["low", "medium", "high"] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];

export const BUILD_MODES = ["inline", "subagent"] as const;
export type BuildMode = (typeof BUILD_MODES)[number];

export const PROJECT_MODES = ["budget", "standard", "premium"] as const;
export type ProjectMode = (typeof PROJECT_MODES)[number];

export const MODEL_TIERS = ["basic", "broad", "deep", "frontier"] as const;
export type ModelTier = (typeof MODEL_TIERS)[number];

export const EMPTY_TIERS = ["up", "down"] as const;
export type EmptyTier = (typeof EMPTY_TIERS)[number];

export const EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
export type Effort = (typeof EFFORTS)[number];

export const CAPABILITY_TAGS = [
  "investigation",
  "specification",
  "planning",
  "writing",
  "verification",
  "backend",
  "frontend",
  "data",
  "infrastructure",
  "testing",
  "debugging",
  "code-review",
  "security-review",
  "ui-design",
] as const;
export type CapabilityTag = (typeof CAPABILITY_TAGS)[number];

export const OPERATING_TRAITS = [
  "long-context",
  "tool-reliability",
  "instruction-following",
  "speed",
] as const;
export type OperatingTrait = (typeof OPERATING_TRAITS)[number];

export type Scored = CapabilityTag | OperatingTrait;

export const NEED_WEIGHTS = { core: 1, useful: 0.5 } as const;

export type TagNeed = {
  readonly tag: Scored;
  readonly weight: keyof typeof NEED_WEIGHTS;
};

export function isOneOf<const T extends readonly string[]>(
  values: T,
  input: unknown,
): input is T[number] {
  return typeof input === "string" && values.includes(input);
}
