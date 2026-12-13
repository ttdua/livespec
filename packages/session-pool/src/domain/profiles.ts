import type { CreateSessionRequest } from "@livespec/contracts";

/** Structurally the `RuntimeReport` of `@livespec/mcp-library`; the domain imports no other package. */
export type RuntimeReport = {
  readonly servers: readonly { readonly name: string; readonly tools: readonly string[] }[];
  readonly tools: readonly string[];
};

export type AgentProfile = {
  readonly name: "pi" | "default";
  readonly steering: "ext" | "hold";
  sessionMeta(r: CreateSessionRequest): Record<string, unknown> | undefined;
  readonly usageSource: "pi-meta" | "usage";
  readonly runtimeReport?: RuntimeReport;
};

function basename(command: string): string {
  const parts = command.split("/");
  return parts[parts.length - 1] ?? command;
}

const PI: AgentProfile = {
  name: "pi",
  // pi-acp has no steering extension until pi-acp-steering (#157); hold at the turn boundary.
  steering: "hold",
  usageSource: "pi-meta",
  sessionMeta: (r) => {
    const piAcp: Record<string, unknown> = {};
    if (r.excludeTools !== undefined && r.excludeTools.length > 0) {
      piAcp.excludeTools = r.excludeTools;
    }
    if (r.skillPaths.length > 0) piAcp.skills = r.skillPaths;
    return { piAcp };
  },
};

const DEFAULT: AgentProfile = {
  name: "default",
  // Used only when the agent also advertises `_meta.steering.supported`.
  steering: "ext",
  usageSource: "usage",
  sessionMeta: () => undefined,
};

/** The profile for an agent command, chosen by the command's file name. */
export function profileFor(command: string): AgentProfile {
  return basename(command) === "pi-acp" ? PI : DEFAULT;
}
