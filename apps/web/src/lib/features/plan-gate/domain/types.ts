import type { BuildMode, CapabilityTag, Difficulty } from "@livespec/contracts";

/** The run of a unit's `Verify` on the base; `output` is `""` while there is none. */
export type RunView = Readonly<{
  state: "red" | "green" | "cannot-run" | "running" | "missing";
  reason?: string;
  output: string;
}>;

export type Proposer = "main-agent" | "decider" | "rules" | "user";

/** One unit of the plan as the gate shows it. */
export type PlanUnitView = Readonly<{
  id: string;
  name: string;
  /** Comment target of the unit. */
  target: string;
  /** How many scenarios it covers. */
  covers: number;
  /** Names of the units it depends on. */
  after: readonly string[];
  files: readonly string[];
  verify: string;
  covered: readonly Readonly<{ requirement: string; scenarios: readonly string[] }>[];
  difficulty: Difficulty;
  tags: readonly CapabilityTag[];
  /** The tags that follow from the files. */
  inferred: readonly CapabilityTag[];
  buildMode: BuildMode;
  proposedBy: Proposer;
  run: RunView;
}>;

/** The scenarios of one requirement of the delta with the names of the units covering each. */
export type RequirementCoverage = Readonly<{
  requirement: string;
  scenarios: readonly Readonly<{ name: string; units: readonly string[] }>[];
}>;

/** One issue of the plan or reason to ask for the gate; `blocks` stops the approval. */
export type Attention = Readonly<{ text: string; blocks: boolean }>;

export type PlanGateView = Readonly<{
  requestId: string;
  projectId: string;
  /** The version of the request the content was read with. */
  version: string;
  contentVersion: string;
  /** The plan changed after the unanswered gate was asked, or after it was answered. */
  changedSince: "asked" | "answered" | null;
  closed: boolean;
  hasDelta: boolean;
  attention: readonly Attention[];
  /** Why the plan cannot be approved now. */
  blocked?: string;
  units: readonly PlanUnitView[];
  coverage: readonly RequirementCoverage[];
  /** How many scenarios no unit covers. */
  gaps: number;
}>;
