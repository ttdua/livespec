import type { Priority, SessionId, SessionRole } from "@livespec/contracts";
import { WARM_HORIZON_MS } from "./values.ts";

/** 1: work in progress; 2: a replacement main session; 3: new work. */
export type Tier = 1 | 2 | 3;

/** Everything the slot order needs of a waiting request; all of it is stored on the session rows. */
export type SlotOrder = {
  readonly tier: Tier;
  readonly priority: Priority;
  /** Creation of the subject's first main or Shaping session. */
  readonly subjectStart: Date;
  /** The change is paused: its launches are held. */
  readonly paused: boolean;
};

export type Waiting =
  | {
      readonly kind: "wake";
      readonly sessionId: SessionId;
      readonly requestedAt: Date;
      readonly order: SlotOrder;
      readonly warmUntil?: Date;
    }
  | {
      readonly kind: "launch";
      readonly sessionId: SessionId;
      readonly requestedAt: Date;
      readonly order: SlotOrder;
    };

/** Tier of a launch: main and Shaping by generation, a subagent by whether its subject runs. */
export function launchTier(s: {
  readonly role: SessionRole;
  readonly generation: number | null;
  readonly subjectLive: boolean;
}): Tier {
  if (s.role === "main" || s.role === "shaping") return (s.generation ?? 1) > 1 ? 2 : 3;
  return s.subjectLive ? 1 : 3;
}

const PRIORITY_RANK: Record<Priority, number> = { urgent: 0, high: 1, normal: 2, low: 3 };

const cmp = (a: number, b: number): number => (a < b ? -1 : a > b ? 1 : 0);
const cmpText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const warm = (w: Waiting, now: Date): boolean =>
  w.kind === "wake" && w.warmUntil !== undefined && w.warmUntil.getTime() > now.getTime();

/** Tier, priority, subject start, warm wake, wake before launch, request time, session id. */
function compare(a: Waiting, b: Waiting, now: Date): number {
  return (
    cmp(a.order.tier, b.order.tier) ||
    cmp(PRIORITY_RANK[a.order.priority], PRIORITY_RANK[b.order.priority]) ||
    cmp(a.order.subjectStart.getTime(), b.order.subjectStart.getTime()) ||
    cmp(warm(a, now) ? 0 : 1, warm(b, now) ? 0 : 1) ||
    cmp(a.kind === "wake" ? 0 : 1, b.kind === "wake" ? 0 : 1) ||
    cmp(a.requestedAt.getTime(), b.requestedAt.getTime()) ||
    cmpText(a.sessionId, b.sessionId)
  );
}

const held = (w: Waiting): boolean => w.kind === "launch" && w.order.paused;

/** The request to serve next; launches of a paused change are never chosen. */
export function nextToServe(w: readonly Waiting[], now: Date): Waiting | undefined {
  return w.filter((x) => !held(x)).toSorted((a, b) => compare(a, b, now))[0];
}

/** Time until which a session whose last turn ended at `endedAt` counts as warm. */
export const warmUntilOf = (endedAt: Date): Date => new Date(endedAt.getTime() + WARM_HORIZON_MS);
