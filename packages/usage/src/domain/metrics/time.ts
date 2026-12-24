import type { ChangeId, PhaseKind, RequestId } from "@livespec/contracts";
import type { ChangeFact, RequestFact } from "../facts.ts";
import { byInstantThenId, groupBy } from "./order.ts";

export type TimeMetrics = {
  timePerPhaseMs: readonly { phaseKind: PhaseKind; ms: number }[];
  waiting: {
    /** Total waiting of every request whose waiting ended: answered, withdrawn, or a Shaping
     * review with changes requested. */
    answeredMs: number;
    /** How many requests `answeredMs` covers. */
    answered: number;
    open: readonly { requestId: RequestId; ageMs: number }[];
  };
};

/** Phase spans of one change: each entry runs to the next entry, merge, abandon or `now`. */
function phaseSpans(facts: readonly ChangeFact[], now: Date) {
  const ordered = facts.map((f) => ({ ...f, id: f.eventId })).toSorted(byInstantThenId);
  const spans: { phaseKind: PhaseKind; ms: number }[] = [];
  let open: { phaseKind: PhaseKind; since: number } | undefined;
  const close = (end: number) => {
    if (open !== undefined) spans.push({ phaseKind: open.phaseKind, ms: end - open.since });
    open = undefined;
  };
  for (const f of ordered) {
    if (f.kind === "phase-entered" && f.phaseKind !== undefined) {
      close(f.at.getTime());
      open = { phaseKind: f.phaseKind, since: f.at.getTime() };
    } else if (f.kind === "merged" || f.kind === "abandoned") close(f.at.getTime());
  }
  close(now.getTime());
  return spans;
}

function timePerPhase(changes: readonly ChangeFact[], now: Date): TimeMetrics["timePerPhaseMs"] {
  const totals = new Map<PhaseKind, number>();
  for (const facts of groupBy(changes, (c): ChangeId => c.changeId).values()) {
    for (const s of phaseSpans(facts, now)) {
      totals.set(s.phaseKind, (totals.get(s.phaseKind) ?? 0) + s.ms);
    }
  }
  return [...totals].map(([phaseKind, ms]) => ({ phaseKind, ms }));
}

function waiting(requests: readonly RequestFact[], now: Date): TimeMetrics["waiting"] {
  const answered = requests.flatMap((r) =>
    r.answeredAt === undefined ? [] : [{ openedAt: r.openedAt, answeredAt: r.answeredAt }],
  );
  return {
    answeredMs: answered.reduce((n, r) => n + (r.answeredAt.getTime() - r.openedAt.getTime()), 0),
    answered: answered.length,
    open: requests
      .filter((r) => r.answeredAt === undefined)
      .map((r) => ({ requestId: r.requestId, ageMs: now.getTime() - r.openedAt.getTime() })),
  };
}

export function timeMetrics(facts: {
  changes: readonly ChangeFact[];
  requests: readonly RequestFact[];
  now: Date;
}): TimeMetrics {
  return {
    timePerPhaseMs: timePerPhase(facts.changes, facts.now),
    waiting: waiting(facts.requests, facts.now),
  };
}
