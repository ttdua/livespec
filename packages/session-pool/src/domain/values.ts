import type { ChangeId, ShapingId } from "@livespec/contracts";
import type { ToolSummary } from "./tool-detail.ts";

export const POOL_SESSION_STATES = [
  "pending",
  "starting",
  "idle",
  "running",
  "resting",
  "closed",
  "failed",
] as const;
export type PoolSessionState = (typeof POOL_SESSION_STATES)[number];

/** Same shape as `SessionSubject` of `@livespec/mcp`. */
export type SessionSubject =
  | { readonly kind: "shaping"; readonly id: ShapingId }
  | { readonly kind: "change"; readonly id: ChangeId };

export const ACTIVITY_KINDS = ["message", "tool-call", "warning", "permission", "effort"] as const;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];

export type ActivityRow = {
  readonly seq: number;
  readonly kind: ActivityKind;
  readonly text: string;
  readonly at: Date;
  /** Of a tool call that ended with diffs or output; its content is read by `seq`. */
  readonly summary?: ToolSummary;
};

/** A session is warm when its last turn ended less than this long ago. */
export const WARM_HORIZON_MS = 30 * 60 * 1000;
