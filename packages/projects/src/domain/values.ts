import type { EmptyTier, ModelRef, ProjectId, ProjectMode, RepoRef } from "@livespec/contracts";

import type { OutboxRetentionDays } from "./retention.ts";

export const FORGE_KINDS = ["github", "gitea"] as const;
export type ForgeKind = (typeof FORGE_KINDS)[number];

export const PLAN_GATES = ["always", "on-escalation"] as const;
export type PlanGate = (typeof PLAN_GATES)[number];

export const DEPENDENCY_BLOCKS = ["start", "build"] as const;
export type DependencyBlock = (typeof DEPENDENCY_BLOCKS)[number];

export const SPEC_CONCURRENCIES = ["lock", "detect"] as const;
export type SpecConcurrency = (typeof SPEC_CONCURRENCIES)[number];

export { DEFAULT_OUTBOX_RETENTION_DAYS, OUTBOX_RETENTION_CHOICES } from "./retention.ts";
export type { OutboxRetentionDays } from "./retention.ts";

export type ProjectRepo = RepoRef & { readonly forge: ForgeKind };

export type ProjectSettings = Readonly<{
  connection: string;
  orchestratorModel: ModelRef;
  mode: ProjectMode;
  frontier: boolean;
  emptyTier: EmptyTier;
  planGate: PlanGate;
  dependencyBlock: DependencyBlock;
  specConcurrency: SpecConcurrency;
  workflowPack: string;
  writableFolders: readonly string[];
}>;

export type ProjectSettingName = keyof ProjectSettings;
export type ProjectSettingsPatch = Partial<ProjectSettings>;

export const DEFAULT_PROJECT_SETTINGS: Omit<ProjectSettings, "connection" | "orchestratorModel"> = {
  mode: "standard",
  frontier: false,
  emptyTier: "up",
  planGate: "always",
  dependencyBlock: "start",
  specConcurrency: "lock",
  workflowPack: "agent-skills",
  writableFolders: [],
};

export type AppSettings = Readonly<{
  projectsRoot: string;
  limits: Readonly<{ totalSessions: number; shapingSessions: number }>;
  reviewerIndependence: boolean;
  outboxRetentionDays: OutboxRetentionDays;
}>;

export type AppSettingsPatch = {
  projectsRoot?: string;
  limits?: { totalSessions?: number; shapingSessions?: number };
  reviewerIndependence?: boolean;
  outboxRetentionDays?: OutboxRetentionDays;
};

export type NewProjectInput = {
  repo: ProjectRepo;
  integrationBranch: string;
  connection: string;
  orchestratorModel: ModelRef;
};

export type Versioned<T> = Readonly<{ version: number; value: T }>;

export type HistoryEntry<T> = Readonly<{
  version: number;
  settings: T;
  changed: readonly string[];
  changedAt: Date;
}>;

export type Project = Readonly<{
  id: ProjectId;
  repo: ProjectRepo;
  integrationBranch: string;
  clonePath: string;
  createdAt: Date;
  settings: Versioned<ProjectSettings>;
}>;

export type ProjectErrorCode =
  | "invalid-settings"
  | "project-exists"
  | "project-not-found"
  | "settings-conflict"
  | "pack-switch-refused"
  | "pack-not-installed"
  | "model-not-in-pool";

/** Work that holds a project's workflow pack in place. */
export type Holder = Readonly<{ kind: "change" | "shaping"; id: string; title?: string }>;
