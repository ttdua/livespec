import type { AgentId, InputId, SessionId } from "../../kernel/ids.ts";
import type { ModelRef, TokenUsage } from "../../kernel/records.ts";
import type { Async } from "../../kernel/result.ts";
import type { Effort, SessionRole } from "../../kernel/values.ts";

export type AgentSessionErrorCode = "not-found" | "closed" | "unavailable" | "failed";

export type McpServerSpec =
  | {
      readonly transport: "http";
      readonly name: string;
      readonly url: string;
      readonly headers?: Readonly<Record<string, string>>;
    }
  | {
      readonly transport: "stdio";
      readonly name: string;
      readonly command: string;
      readonly args: readonly string[];
      readonly env: Readonly<Record<string, string>>;
    };

/** Why a permission request was allowed or denied. */
export type PermissionReason =
  "inside-worktree" | "no-location" | "outside-worktree" | "role-read-only";

/**
 * What a sandboxed agent process may not change. Every path must be absolute and real
 * (symbolic links resolved). Of the locked paths, only `scratch`, `writablePaths` and
 * `writableFiles` stay writable.
 */
export type SessionConfinement = {
  readonly lockedPaths: readonly string[];
  readonly scratch: string;
  /** Temporary folder inside `scratch`. */
  readonly tmp: string;
  /** Existing folders besides `scratch` that stay writable. */
  readonly writablePaths: readonly string[];
  /** Existing files that stay writable. */
  readonly writableFiles: readonly string[];
};

export type CreateSessionRequest = {
  readonly sessionId: SessionId;
  readonly agentId: AgentId;
  readonly model: ModelRef;
  readonly effort: Effort;
  readonly cwd: string;
  readonly role: SessionRole;
  readonly tools: readonly string[];
  readonly skillPaths: readonly string[];
  readonly mcpServers: readonly McpServerSpec[];
  readonly excludeTools?: readonly string[];
  /** Text the agent receives once, with the first Input of the session. */
  readonly preamble?: string;
  /** Required by the ACP adapter for read-only roles; ignored for other roles. */
  readonly confinement?: SessionConfinement;
};

export type SessionHandle = {
  readonly sessionId: SessionId;
  readonly agentSessionId: string;
};

export type SessionState = "idle" | "running" | "closed";

export type InputDelivery = {
  readonly inputId: InputId;
  readonly text: string;
};

export type DeliverResult = "started" | "steered";

export type FileDiff = {
  readonly path: string;
  /** Absent for a file the call created. */
  readonly oldText?: string;
  readonly newText: string;
};

export type SessionUpdate =
  | { readonly kind: "turn-started"; readonly inputIds: readonly InputId[] }
  | { readonly kind: "message"; readonly text: string }
  | {
      readonly kind: "tool-call";
      readonly name: string;
      readonly status: "started" | "completed" | "failed";
      /** Set only on `completed` and `failed`, as is `output`. */
      readonly diffs?: readonly FileDiff[];
      readonly output?: string;
    }
  | {
      readonly kind: "turn-ended";
      readonly reason: "completed" | "interrupted" | "failed";
      readonly usage: TokenUsage;
    }
  | { readonly kind: "warning"; readonly message: string }
  | {
      readonly kind: "permission";
      readonly tool: string;
      readonly toolKind: string;
      readonly decision: "allowed" | "denied";
      readonly reason: PermissionReason;
    }
  | { readonly kind: "exited"; readonly code: number | null };

type C = AgentSessionErrorCode;

export interface AgentSessionPort {
  /** Fails with `closed` when the session is closed before the agent has opened it. */
  create(req: CreateSessionRequest): Async<SessionHandle, C>;
  /** Fails with `closed` when the session is closed before the agent has reopened it. */
  resume(req: CreateSessionRequest & { readonly agentSessionId: string }): Async<SessionHandle, C>;
  /** Idempotent per input id: a repeated id returns the first result and delivers nothing. */
  deliver(id: SessionId, input: InputDelivery): Async<DeliverResult, C>;
  setEffort(id: SessionId, effort: Effort): Async<void, C>;
  interrupt(id: SessionId): Async<void, C>;
  /**
   * Ends the session. One whose `create` or `resume` is still pending is ended too: that call fails
   * promptly, and the session id can be created or resumed again.
   */
  close(id: SessionId): Async<void, C>;
  state(id: SessionId): Async<SessionState, C>;
  subscribe(id: SessionId, listener: (u: SessionUpdate) => void): () => void;
}
