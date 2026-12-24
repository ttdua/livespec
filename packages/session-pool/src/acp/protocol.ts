import type { FileDiff, McpServerSpec } from "@livespec/contracts";

/** What `initialize` told us about the agent; version-neutral. */
export type AgentInfo = {
  readonly name: string | undefined;
  /** `_meta.steering.supported` of the `initialize` answer. */
  readonly steering: boolean;
  readonly loadSession: boolean;
  readonly resume: boolean;
  readonly close: boolean;
  readonly mcpHttp: boolean;
};

/** A select config option of a session (`model`, `thought_level`, ...). */
export type ConfigOption = {
  readonly id: string;
  readonly category: string;
  readonly current: string;
  readonly values: readonly string[];
};

/** The ACP session modes an agent answered with; `undefined` when it has none. */
export type SessionModes = {
  readonly current: string;
  readonly available: readonly string[];
};

export type OpenedSession = {
  readonly sessionId: string;
  readonly configOptions: readonly ConfigOption[];
  readonly mode: SessionModes | undefined;
};

export type SessionParams = {
  readonly cwd: string;
  readonly mcpServers: readonly McpServerSpec[];
  readonly meta: Readonly<Record<string, unknown>> | undefined;
};

export type ResumeParams = SessionParams & {
  readonly sessionId: string;
  readonly via: "resume" | "load";
};

/** Top-level `_meta` keys of a prompt or steering request (trace propagation). */
export type RequestMeta = Readonly<Record<string, string>>;

/** What the agent did with a steered Input; wire names stay in `acp/v1/`. */
export type SteeringOutcome = "steered" | "prompt-required" | "started-new-turn";

export type PromptAnswer = {
  readonly stopReason: string;
  /** The whole response, for the profile's usage mapping. */
  readonly response: unknown;
};

export type ToolStatus = "pending" | "in_progress" | "completed" | "failed";

export type AgentUpdate =
  | { readonly kind: "message"; readonly text: string }
  | {
      readonly kind: "tool-call";
      readonly id: string;
      readonly title: string | undefined;
      readonly status: ToolStatus | undefined;
      /** The diffs and the joined text of this update's content; empty and `undefined` without. */
      readonly diffs: readonly FileDiff[];
      readonly output: string | undefined;
    };

export type PermissionAsk = {
  readonly title: string | undefined;
  readonly toolKind: string | undefined;
  readonly locations: readonly string[];
  readonly options: readonly { readonly id: string; readonly kind: string }[];
};

export type PermissionAnswer =
  { readonly outcome: "selected"; readonly optionId: string } | { readonly outcome: "cancelled" };

/** A JSON-RPC error answer or a broken connection (`code` undefined). */
export class AcpRequestError extends Error {
  readonly code: number | undefined;

  constructor(message: string, code: number | undefined, options?: ErrorOptions) {
    super(message, options);
    this.name = "AcpRequestError";
    this.code = code;
  }
}

/** The adapter's view of one ACP connection; `v1/` implements it, #159 adds `v2/`. */
export interface AcpSessionProtocol {
  initialize(): Promise<AgentInfo>;
  newSession(p: SessionParams): Promise<OpenedSession>;
  resumeSession(p: ResumeParams): Promise<OpenedSession>;
  /** `blocks` become text content blocks, in order. */
  prompt(sessionId: string, blocks: readonly string[], meta: RequestMeta): Promise<PromptAnswer>;
  steer(sessionId: string, blocks: readonly string[], meta: RequestMeta): Promise<SteeringOutcome>;
  /** Returns the session's options after the change. */
  setOption(sessionId: string, configId: string, value: string): Promise<readonly ConfigOption[]>;
  setMode(sessionId: string, modeId: string): Promise<void>;
  cancel(sessionId: string): Promise<void>;
  close(sessionId: string): Promise<void>;
  onUpdate(f: (sessionId: string, u: AgentUpdate) => void): void;
  onPermission(f: (sessionId: string, ask: PermissionAsk) => Promise<PermissionAnswer>): void;
  /** Closes the connection; pending requests reject. */
  dispose(): void;
}

export type AgentProcess = {
  readonly stdin: WritableStream<Uint8Array>;
  readonly stdout: ReadableStream<Uint8Array>;
  readonly exited: Promise<number | null>;
  stderrTail(): string;
  /** Kills the process group; resolves once the process has exited. */
  kill(): Promise<void>;
};

export type AgentSpawner = {
  /** Throws when the command cannot be started. */
  spawn(a: {
    readonly command: string;
    readonly args: readonly string[];
    readonly cwd: string;
    readonly env: Readonly<Record<string, string>>;
  }): AgentProcess;
};

export type PathResolver = {
  /** `realpath` of the deepest existing ancestor, with the missing rest appended. */
  realpathOfDeepestExisting(path: string): Promise<string>;
};
