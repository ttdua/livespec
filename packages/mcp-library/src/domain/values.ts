import type {
  AgentId,
  McpServerSpec,
  PhaseKind,
  ProjectId,
  SessionRole,
} from "@livespec/contracts";

export const MAX_NAME_LENGTH = 64;
export const MAX_VARIABLES = 32;
export const NAME_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;
export const RESERVED_NAMES: ReadonlySet<string> = new Set(["livespec"]);

export type ServerTransport =
  | { kind: "stdio"; command: string; args: readonly string[] }
  | { kind: "http"; url: string; headers: Readonly<Record<string, string>> };

export type ServerDefinition = {
  name: string;
  transport: ServerTransport;
  variables: readonly string[];
};

export const CHECK_OUTCOMES = [
  "ok",
  "missing-variable",
  "start-failed",
  "timeout",
  "protocol-error",
] as const;
export type CheckOutcome = (typeof CHECK_OUTCOMES)[number];
export type ToolInfo = { name: string; description: string };
export type ServerCheck = {
  outcome: CheckOutcome;
  message: string;
  missing: readonly string[];
  tools: readonly ToolInfo[];
  checkedAt: string;
};

export type Limits = {
  roles: readonly SessionRole[] | null;
  phaseKinds: readonly PhaseKind[] | null;
};

export type LibraryServerView = ServerDefinition & {
  check: ServerCheck | null;
  optIn: Limits | null;
};

export type RuntimeReport = {
  servers: readonly { name: string; tools: readonly string[] }[];
  tools: readonly string[];
};

export type Denial = { role: SessionRole | null; kind: "server" | "tool"; name: string };

export type DeniedFor = "all" | readonly SessionRole[] | null;

export type RuntimeView = {
  reportedAt: string | null;
  servers: readonly {
    name: string;
    tools: readonly string[];
    flagged: boolean;
    deniedFor: DeniedFor;
  }[];
  tools: readonly { name: string; deniedFor: DeniedFor }[];
  unmatched: readonly Denial[];
};

export type SkippedServer = {
  name: string;
  reason: "missing-variable" | "denied";
  variables?: readonly string[];
};

export type SessionPlan = {
  mcpServers: readonly McpServerSpec[];
  tools: readonly string[];
  excludeTools: readonly string[];
  skipped: readonly SkippedServer[];
};

export type McpLibraryErrorCode =
  | "invalid-server"
  | "name-taken"
  | "server-not-found"
  | "project-not-found"
  | "invalid-setting";

export type PlanRequest = {
  projectId: ProjectId;
  agentId: AgentId;
  role: SessionRole;
  phaseKind?: PhaseKind;
  baseTools: readonly string[];
};
