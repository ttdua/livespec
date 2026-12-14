import type { AgentId, Async, McpServerSpec, ProjectId } from "@livespec/contracts";
import type {
  Denial,
  LibraryServerView,
  Limits,
  PlanRequest,
  RuntimeReport,
  RuntimeView,
  ServerCheck,
  ServerDefinition,
  SessionPlan,
  ToolInfo,
} from "./domain/values.ts";

export type SecretOrigin = "environment" | "keychain";

export type SecretSource = {
  get(name: string): Promise<{ value: string; origin: SecretOrigin } | undefined>;
};

export type Keychain = { get(q: { service: string; name: string }): Promise<string | null> };

export type ProbeErrorCode = "start-failed" | "timeout" | "protocol-error";

export type McpProbe = {
  listTools(
    spec: McpServerSpec,
    o: { timeoutMs: number },
  ): Async<readonly ToolInfo[], ProbeErrorCode>;
};

export type ProjectDirectory = { exists(id: ProjectId): Promise<boolean> };

export type McpLibrary = {
  addServer(d: ServerDefinition): Async<ServerDefinition, "invalid-server" | "name-taken">;
  updateServer(d: ServerDefinition): Async<ServerDefinition, "invalid-server" | "server-not-found">;
  removeServer(name: string): Async<{ optedIn: readonly ProjectId[] }, "server-not-found">;
  optIn(
    p: ProjectId,
    name: string,
    l?: Partial<Limits>,
  ): Async<Limits, "project-not-found" | "server-not-found" | "invalid-setting">;
  optOut(p: ProjectId, name: string): Async<void, "project-not-found" | "server-not-found">;
  checkServer(name: string): Async<ServerCheck, "server-not-found">;
  reportRuntimeTools(a: AgentId, r: RuntimeReport): Promise<void>;
  deny(p: ProjectId, d: Denial): Async<void, "project-not-found" | "invalid-setting">;
  allow(p: ProjectId, d: Denial): Async<void, "project-not-found">;
  listServers(p?: ProjectId): Promise<readonly LibraryServerView[]>;
  runtimeTools(q: { projectId: ProjectId; agentId: AgentId }): Promise<RuntimeView>;
  planSession(r: PlanRequest): Async<SessionPlan, "project-not-found">;
};
