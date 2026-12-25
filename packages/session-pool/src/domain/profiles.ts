import type { CreateSessionRequest, SessionRole } from "@livespec/contracts";
import { READ_ONLY_ROLES } from "./roles.ts";
import { type KnownRuntime, runtimesFrom } from "./runtimes.ts";
import { NO_SANDBOX_ACCESS, type SandboxAccess } from "./sandbox-access.ts";

/** Structurally the `RuntimeReport` of `@livespec/mcp-library`; the domain imports no other package. */
export type RuntimeReport = {
  readonly servers: readonly { readonly name: string; readonly tools: readonly string[] }[];
  readonly tools: readonly string[];
};

export type ProfileName = "pi" | "pig" | "opencode" | "claude" | "default";
export type ReadOnlyEnforcement = "exclude" | "deny-list" | "permission" | "none";
/** How skills reach the agent; declared here so the domain imports no other package. */
export type SkillDelivery = "flag" | "project-dir" | "inline";

/** How livespec launches an agent by default: the label shown to users and the command with its arguments. */
export type AgentLaunch = {
  readonly label: string;
  readonly command: string;
  readonly args: readonly string[];
};

export type AgentProfile = {
  readonly name: ProfileName;
  /** Agent names accepted from `initialize`; `"any"` accepts every name. */
  readonly reportedNames: readonly string[] | "any";
  readonly steering: "ext" | "hold";
  readonly usageSource: "pi-meta" | "usage";
  /** `undefined` keeps the agent row's delivery. */
  readonly skillDelivery: SkillDelivery | undefined;
  readonly readOnly: ReadOnlyEnforcement;
  mode(role: SessionRole): string | undefined;
  env(role: SessionRole): Readonly<Record<string, string>>;
  /** What the agent needs inside the sandbox when it runs the model `modelId`. */
  sandboxAccess(modelId: string): SandboxAccess;
  sessionMeta(r: CreateSessionRequest): Record<string, unknown> | undefined;
  readonly runtimeReport?: RuntimeReport;
  /** How livespec launches this agent by default; absent when it has no default launch. */
  readonly launch?: AgentLaunch;
};

export function accepts(p: AgentProfile, reportedName: string): boolean {
  return p.reportedNames === "any" || p.reportedNames.includes(reportedName);
}

const NO_ENV = (): Readonly<Record<string, string>> => ({});
const NO_MODE = (): string | undefined => undefined;

const CLAUDE_ACCESS: SandboxAccess = {
  write: ["~/.claude"],
  writeFiles: ["~/.claude.json"],
  read: [],
  keychain: true,
};

/** pi's own folders; a `claude-code/` model also runs Claude Code, so it needs Claude's. */
function piFamilyAccess(name: "pi" | "pig", modelId: string): SandboxAccess {
  const claude = modelId.startsWith("claude-code/") ? CLAUDE_ACCESS : NO_SANDBOX_ACCESS;
  return {
    write: [`~/.${name}`, "~/.cache/pi", ...claude.write],
    writeFiles: claude.writeFiles,
    read: ["~/.agents"],
    keychain: claude.keychain,
  };
}

/** pi and PiG run behind the same `pi-acp` adapter, so they share every profile value but the name and launch. */
const piFamily = (name: "pi" | "pig", launch: AgentLaunch): AgentProfile => ({
  name,
  reportedNames: ["pi-acp"],
  steering: "ext",
  usageSource: "pi-meta",
  skillDelivery: "flag",
  readOnly: "exclude",
  launch,
  mode: NO_MODE,
  env: NO_ENV,
  sandboxAccess: (modelId) => piFamilyAccess(name, modelId),
  sessionMeta: (r) => {
    const piAcp: Record<string, unknown> = {};
    if (r.excludeTools !== undefined && r.excludeTools.length > 0) {
      piAcp.excludeTools = r.excludeTools;
    }
    if (r.skillPaths.length > 0) piAcp.skills = r.skillPaths;
    return { piAcp };
  },
});

const PI = piFamily("pi", { label: "pi (pi-acp)", command: "pi-acp", args: [] });
const PIG = piFamily("pig", {
  label: "PiG (pi-acp)",
  command: "pi-acp",
  args: ["--runtime", "pig"],
});

const OPENCODE_READ_ONLY_CONFIG = '{"permission":{"edit":"ask"}}';

const OPENCODE: AgentProfile = {
  name: "opencode",
  reportedNames: ["OpenCode"],
  steering: "ext",
  usageSource: "usage",
  skillDelivery: "project-dir",
  readOnly: "permission",
  launch: { label: "opencode (opencode acp)", command: "opencode", args: ["acp"] },
  mode: NO_MODE,
  env: (role) =>
    READ_ONLY_ROLES.includes(role) ? { OPENCODE_CONFIG_CONTENT: OPENCODE_READ_ONLY_CONFIG } : {},
  sandboxAccess: () => ({
    ...NO_SANDBOX_ACCESS,
    write: [
      "~/.config/opencode",
      "~/.local/share/opencode",
      "~/.local/state/opencode",
      "~/.cache/opencode",
    ],
  }),
  sessionMeta: () => undefined,
};

/** Claude's built-in tool names for each excluded tool; other names pass unchanged. */
const CLAUDE_TOOLS: Readonly<Record<string, readonly string[]>> = {
  edit: ["Edit", "MultiEdit", "NotebookEdit"],
  write: ["Write"],
};

const CLAUDE: AgentProfile = {
  name: "claude",
  reportedNames: ["@agentclientprotocol/claude-agent-acp"],
  steering: "ext",
  usageSource: "usage",
  skillDelivery: "project-dir",
  readOnly: "deny-list",
  launch: {
    label: "Claude (claude-agent-acp)",
    command: "npx",
    args: ["-y", "@agentclientprotocol/claude-agent-acp@0.117.1"],
  },
  mode: () => "bypassPermissions",
  env: NO_ENV,
  sandboxAccess: () => ({ ...CLAUDE_ACCESS, write: [...CLAUDE_ACCESS.write, "~/.npm"] }),
  sessionMeta: (r) => {
    const disallowedTools = (r.excludeTools ?? []).flatMap((t) => CLAUDE_TOOLS[t] ?? [t]);
    if (disallowedTools.length === 0) return undefined;
    return { claudeCode: { options: { disallowedTools } } };
  },
};

const DEFAULT: AgentProfile = {
  name: "default",
  reportedNames: "any",
  // Unverified agents hold Inputs to the turn boundary; codex-acp on ACP v1 drops a steer that lands
  // after its turn ends (`trackSteerLanding`), its profile comes with #176.
  steering: "hold",
  usageSource: "usage",
  skillDelivery: undefined,
  readOnly: "none",
  mode: NO_MODE,
  env: NO_ENV,
  sandboxAccess: () => NO_SANDBOX_ACCESS,
  sessionMeta: () => undefined,
};

const PACKAGE_RUNNERS: readonly string[] = ["npx", "bunx", "pnpx"];

function basename(path: string): string {
  const parts = path.split("/");
  return parts[parts.length - 1] ?? path;
}

/** The agent's program name: the command's file name, or the package a runner starts. */
function programName(agent: {
  readonly command: string;
  readonly args: readonly string[];
}): string {
  const command = basename(agent.command);
  if (!PACKAGE_RUNNERS.includes(command)) return command;
  const spec = agent.args.find((a) => !a.startsWith("-"));
  if (spec === undefined) return command;
  const unversioned = spec.replace(/(?<=.)@[^/@]*$/, "");
  return basename(unversioned);
}

/** The runtime `pi-acp` is asked for by `--runtime <v>` or `--runtime=<v>`; `pi` when absent. */
function piAcpRuntime(args: readonly string[]): "pi" | "pig" {
  const joined = args.includes("--runtime=pig");
  const split = args.some((a, i) => a === "--runtime" && args[i + 1] === "pig");
  return joined || split ? "pig" : "pi";
}

const PROFILES_BY_PROGRAM: Readonly<Record<string, AgentProfile>> = {
  "pi-acp": PI,
  opencode: OPENCODE,
  ocd: OPENCODE,
  "claude-agent-acp": CLAUDE,
};

/** Profiles in selection-table order, each once. */
const ORDERED_PROFILES: readonly AgentProfile[] = [PI, PIG, OPENCODE, CLAUDE];

/** The agent runtimes livespec can launch by default, in profile order. */
export function knownRuntimes(): readonly KnownRuntime[] {
  return runtimesFrom(ORDERED_PROFILES);
}

/** The profile for an agent, chosen by its program name (through `npx`/`bunx`/`pnpx` too). */
export function profileFor(agent: {
  readonly command: string;
  readonly args: readonly string[];
}): AgentProfile {
  const program = programName(agent);
  if (program === "pi-acp") return piAcpRuntime(agent.args) === "pig" ? PIG : PI;
  return PROFILES_BY_PROGRAM[program] ?? DEFAULT;
}
