import {
  isOneOf,
  PHASE_KINDS,
  REQUEST_KINDS,
  type ChangeId,
  type EventId,
  type ProjectId,
  type RequestId,
  type UnitId,
} from "@livespec/contracts";
import type { Kysely } from "kysely";
import type { AttemptFact, ChangeFact, WorkflowFacts } from "../domain/facts.ts";
import type { UsageTables } from "./schema.ts";

export type FactQuery = {
  from: Date;
  to: Date;
  projectId?: ProjectId;
  changeId?: ChangeId;
};

export interface FactRepository {
  /** Facts in `[from, to)` by instant; requests by `opened_at`; decisions ignore `changeId`. */
  list(q: FactQuery): Promise<WorkflowFacts>;
  /** All retained attempts of the units, regardless of window. */
  attemptsOfUnits(ids: readonly UnitId[]): Promise<readonly AttemptFact[]>;
  mergedChangeIds(q: FactQuery): Promise<readonly ChangeId[]>;
  deleteBefore(cutoff: Date): Promise<number>;
}

const CHANGE_KINDS = ["created", "phase-entered", "merged", "abandoned"] as const;
const OUTCOMES = ["green", "red"] as const;
const DECISIONS = ["session", "effort", "build-mode", "scoring"] as const;

function corrupt(table: string, id: string, what: string, value: string): Error {
  return new Error(`corrupt ${table} ${id}: unknown ${what} ${value}`);
}

function checked<T extends string>(
  values: readonly T[],
  table: string,
  id: string,
  what: string,
  value: string,
): T {
  if (!isOneOf(values, value)) throw corrupt(table, id, what, value);
  return value;
}

function toAttempt(r: {
  event_id: string;
  project_id: string;
  change_id: string;
  unit_id: string;
  round: number;
  outcome: string;
  at: number;
}): AttemptFact {
  return {
    eventId: r.event_id as EventId,
    projectId: r.project_id as ProjectId,
    changeId: r.change_id as ChangeId,
    unitId: r.unit_id as UnitId,
    round: r.round,
    outcome: checked(OUTCOMES, "usage_unit_attempts", r.event_id, "outcome", r.outcome),
    at: new Date(r.at),
  };
}

export function createFactRepository(db: Kysely<UsageTables>): FactRepository {
  const changeRows = (q: FactQuery) => {
    let b = db
      .selectFrom("usage_change_events")
      .selectAll()
      .where("at", ">=", q.from.getTime())
      .where("at", "<", q.to.getTime());
    if (q.projectId !== undefined) b = b.where("project_id", "=", q.projectId);
    if (q.changeId !== undefined) b = b.where("change_id", "=", q.changeId);
    return b.orderBy("at").orderBy("event_id");
  };

  async function list(q: FactQuery): Promise<WorkflowFacts> {
    const from = q.from.getTime();
    const to = q.to.getTime();
    const changes = (await changeRows(q).execute()).map((r): ChangeFact => ({
      eventId: r.event_id as EventId,
      projectId: r.project_id as ProjectId,
      changeId: r.change_id as ChangeId,
      kind: checked(CHANGE_KINDS, "usage_change_events", r.event_id, "kind", r.kind),
      ...(r.phase_kind === null
        ? {}
        : {
            phaseKind: checked(
              PHASE_KINDS,
              "usage_change_events",
              r.event_id,
              "phase",
              r.phase_kind,
            ),
          }),
      at: new Date(r.at),
    }));

    let rq = db
      .selectFrom("usage_requests")
      .selectAll()
      .where("opened_at", ">=", from)
      .where("opened_at", "<", to);
    if (q.projectId !== undefined) rq = rq.where("project_id", "=", q.projectId);
    if (q.changeId !== undefined) rq = rq.where("change_id", "=", q.changeId);
    const requests = (await rq.orderBy("opened_at").orderBy("request_id").execute()).map((r) => ({
      requestId: r.request_id as RequestId,
      projectId: r.project_id as ProjectId,
      ...(r.change_id === null ? {} : { changeId: r.change_id as ChangeId }),
      kind: checked(REQUEST_KINDS, "usage_requests", r.request_id, "kind", r.kind),
      openedAt: new Date(r.opened_at),
      ...(r.answered_at === null ? {} : { answeredAt: new Date(r.answered_at) }),
    }));

    let rv = db
      .selectFrom("usage_reviews")
      .selectAll()
      .where("at", ">=", from)
      .where("at", "<", to);
    if (q.projectId !== undefined) rv = rv.where("project_id", "=", q.projectId);
    if (q.changeId !== undefined) rv = rv.where("change_id", "=", q.changeId);
    const reviews = (await rv.orderBy("at").orderBy("event_id").execute()).map((r) => ({
      eventId: r.event_id as EventId,
      projectId: r.project_id as ProjectId,
      changeId: r.change_id as ChangeId,
      ...(r.unit_id === null ? {} : { unitId: r.unit_id as UnitId }),
      phaseKind: checked(PHASE_KINDS, "usage_reviews", r.event_id, "phase", r.phase_kind),
      ...(r.persona === null ? {} : { persona: r.persona }),
      round: r.round,
      findings: r.findings,
      at: new Date(r.at),
    }));

    let at = db
      .selectFrom("usage_unit_attempts")
      .selectAll()
      .where("at", ">=", from)
      .where("at", "<", to);
    if (q.projectId !== undefined) at = at.where("project_id", "=", q.projectId);
    if (q.changeId !== undefined) at = at.where("change_id", "=", q.changeId);
    const attempts = (await at.orderBy("at").orderBy("event_id").execute()).map(toAttempt);

    let dc = db
      .selectFrom("usage_decisions")
      .selectAll()
      .where("at", ">=", from)
      .where("at", "<", to);
    if (q.projectId !== undefined) dc = dc.where("project_id", "=", q.projectId);
    const decisions = (await dc.orderBy("at").orderBy("event_id").execute()).map((r) => ({
      eventId: r.event_id as EventId,
      projectId: r.project_id as ProjectId,
      decision: checked(DECISIONS, "usage_decisions", r.event_id, "decision", r.decision),
      entry: r.entry,
      failedEntries: JSON.parse(r.failed_entries) as string[],
      at: new Date(r.at),
    }));

    return { changes, requests, reviews, attempts, decisions };
  }

  return {
    list,

    async attemptsOfUnits(ids) {
      if (ids.length === 0) return [];
      const rows = await db
        .selectFrom("usage_unit_attempts")
        .selectAll()
        .where("unit_id", "in", ids)
        .orderBy("at")
        .orderBy("event_id")
        .execute();
      return rows.map(toAttempt);
    },

    async mergedChangeIds(q) {
      const rows = await changeRows(q).where("kind", "=", "merged").execute();
      return [...new Set(rows.map((r) => r.change_id as ChangeId))];
    },

    async deleteBefore(cutoff) {
      const t = cutoff.getTime();
      const counts = [
        await db.deleteFrom("usage_change_events").where("at", "<", t).executeTakeFirst(),
        await db.deleteFrom("usage_requests").where("opened_at", "<", t).executeTakeFirst(),
        await db.deleteFrom("usage_reviews").where("at", "<", t).executeTakeFirst(),
        await db.deleteFrom("usage_unit_attempts").where("at", "<", t).executeTakeFirst(),
        await db.deleteFrom("usage_decisions").where("at", "<", t).executeTakeFirst(),
      ];
      return counts.reduce((sum, r) => sum + Number(r.numDeletedRows), 0);
    },
  };
}
