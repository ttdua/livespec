import type { ChangeId, Priority, SessionId } from "@livespec/contracts";
import { WARM_HORIZON_MS } from "./values.ts";

export type LaunchOrder =
  | {
      readonly subject: "change";
      readonly priority: Priority;
      readonly startedAt: Date;
      readonly changeId: ChangeId;
    }
  | { readonly subject: "shaping" };

export type Waiting =
  | {
      readonly kind: "wake";
      readonly sessionId: SessionId;
      readonly requestedAt: Date;
      readonly warmUntil?: Date;
    }
  | {
      readonly kind: "launch";
      readonly sessionId: SessionId;
      readonly requestedAt: Date;
      readonly order: LaunchOrder;
    };

const PRIORITY_RANK: Record<Priority, number> = { urgent: 0, high: 1, normal: 2, low: 3 };

const cmp = (a: number, b: number): number => (a < b ? -1 : a > b ? 1 : 0);
const cmpText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const warm = (w: Waiting & { kind: "wake" }, now: Date): boolean =>
  w.warmUntil !== undefined && w.warmUntil.getTime() > now.getTime();

function compareWakes(
  a: Waiting & { kind: "wake" },
  b: Waiting & { kind: "wake" },
  now: Date,
): number {
  return (
    cmp(warm(a, now) ? 0 : 1, warm(b, now) ? 0 : 1) ||
    cmp(a.requestedAt.getTime(), b.requestedAt.getTime()) ||
    cmpText(a.sessionId, b.sessionId)
  );
}

function compareLaunches(a: Waiting & { kind: "launch" }, b: Waiting & { kind: "launch" }): number {
  const x = a.order;
  const y = b.order;
  if (x.subject !== y.subject) return x.subject === "change" ? -1 : 1;
  if (x.subject === "change" && y.subject === "change") {
    return (
      cmp(PRIORITY_RANK[x.priority], PRIORITY_RANK[y.priority]) ||
      cmp(x.startedAt.getTime(), y.startedAt.getTime()) ||
      cmpText(x.changeId, y.changeId) ||
      cmp(a.requestedAt.getTime(), b.requestedAt.getTime()) ||
      cmpText(a.sessionId, b.sessionId)
    );
  }
  return cmp(a.requestedAt.getTime(), b.requestedAt.getTime()) || cmpText(a.sessionId, b.sessionId);
}

/** Wakes before launches; warm wakes first, then oldest; launches by change order, then Shaping. */
export function nextToServe(w: readonly Waiting[], now: Date): Waiting | undefined {
  const wakes = w.filter((x) => x.kind === "wake");
  const launches = w.filter((x) => x.kind === "launch");
  return (
    wakes.toSorted((a, b) => compareWakes(a, b, now))[0] ?? launches.toSorted(compareLaunches)[0]
  );
}

/** Time until which a session whose last turn ended at `endedAt` counts as warm. */
export const warmUntilOf = (endedAt: Date): Date => new Date(endedAt.getTime() + WARM_HORIZON_MS);
