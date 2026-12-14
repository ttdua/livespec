import type { ChangeId, ShapingId } from "@livespec/contracts";
import type { EffortTriggerKind } from "@livespec/decider-system-one";

export const POOL_SESSION_STATES = [
  "pending",
  "starting",
  "idle",
  "running",
  "closed",
  "failed",
] as const;
export type PoolSessionState = (typeof POOL_SESSION_STATES)[number];

/** Same shape as `SessionSubject` of `@livespec/mcp`. */
export type SessionSubject =
  | { readonly kind: "shaping"; readonly id: ShapingId }
  | { readonly kind: "change"; readonly id: ChangeId };

/** A milestone or other effort trigger an Input carries. */
export type TriggerRef = { readonly kind: EffortTriggerKind; readonly id: string };

export const ACTIVITY_KINDS = ["message", "tool-call", "warning", "permission", "effort"] as const;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];

export type ActivityRow = {
  readonly seq: number;
  readonly kind: ActivityKind;
  readonly text: string;
  readonly at: Date;
};

/** A session is warm when its last turn ended less than this long ago. */
export const WARM_HORIZON_MS = 30 * 60 * 1000;
