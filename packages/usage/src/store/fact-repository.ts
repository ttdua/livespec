import {
  isOneOf,
  PHASE_KINDS,
  REQUEST_KINDS,
  type ChangeId,
  type ProjectId,
  type UnitId,
} from "@livespec/contracts";
import { parseStoredJson, storedId } from "@livespec/store";
import type { Kysely, Selectable } from "kysely";
import * as v from "valibot";
import {
  CHANGE_FACT_KINDS,
  type AttemptFact,
  type ChangeFact,
  type DecisionFact,
  type RequestFact,
  type ReviewFact,
  type WorkflowFacts,
} from "../domain/facts.ts";
import type {
  UsageChangeEventsTable,
  UsageDecisionsTable,
  UsageRequestsTable,
  UsageReviewsTable,
  UsageDb,
  UsageUnitAttemptsTable,
} from "./schema.ts";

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
  /** Latest `limit` attempts of the change at or after `since`, oldest first. */
  attemptsOfChange(
    changeId: ChangeId,
    since: Date,
    limit: number,
  ): Promise<{ readonly attempts: readonly AttemptFact[]; readonly truncated: boolean }>;
  /** Latest `limit` reviews of the change at or after `since`, oldest first. */
  reviewsOfChange(
    changeId: ChangeId,
    since: Date,
    limit: number,
  ): Promise<{ readonly reviews: readonly ReviewFact[]; readonly truncated: boolean }>;
  /**
   * Deletes facts older than `cutoff` from all five tables and returns the row count.
   * The five deletes are atomic only when the repository was built on a transaction
   * (the retention sweep passes one).
   */
  deleteBefore(cutoff: Date): Promise<number>;
}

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

const StringArray = v.array(v.string());

function toChange(r: Selectable<UsageChangeEventsTable>): ChangeFact {
  const owner = `usage_change_events ${r.event_id}`;
  return {
    eventId: storedId("event", owner, r.event_id),
    projectId: storedId("project", owner, r.project_id),
    changeId: storedId("change", owner, r.change_id),
    kind: checked(CHANGE_FACT_KINDS, "usage_change_events", r.event_id, "kind", r.kind),
    ...(r.phase_kind === null
      ? {}
      : {
          phaseKind: checked(PHASE_KINDS, "usage_change_events", r.event_id, "phase", r.phase_kind),
        }),
    at: new Date(r.at),
  };
}

function toRequest(r: Selectable<UsageRequestsTable>): RequestFact {
  const owner = `usage_requests ${r.request_id}`;
  return {
    requestId: storedId("request", owner, r.request_id),
    projectId: storedId("project", owner, r.project_id),
    ...(r.change_id === null ? {} : { changeId: storedId("change", owner, r.change_id) }),
    kind: checked(REQUEST_KINDS, "usage_requests", r.request_id, "kind", r.kind),
    openedAt: new Date(r.opened_at),
    ...(r.answered_at === null ? {} : { answeredAt: new Date(r.answered_at) }),
  };
}

function toReview(r: Selectable<UsageReviewsTable>): ReviewFact {
  const owner = `usage_reviews ${r.event_id}`;
  return {
    eventId: storedId("event", owner, r.event_id),
    projectId: storedId("project", owner, r.project_id),
    changeId: storedId("change", owner, r.change_id),
    ...(r.unit_id === null ? {} : { unitId: storedId("unit", owner, r.unit_id) }),
    phaseKind: checked(PHASE_KINDS, "usage_reviews", r.event_id, "phase", r.phase_kind),
    ...(r.persona === null ? {} : { persona: r.persona }),
    round: r.round,
    findings: r.findings,
    at: new Date(r.at),
  };
}

function toAttempt(r: Selectable<UsageUnitAttemptsTable>): AttemptFact {
  const owner = `usage_unit_attempts ${r.event_id}`;
  return {
    eventId: storedId("event", owner, r.event_id),
    projectId: storedId("project", owner, r.project_id),
    changeId: storedId("change", owner, r.change_id),
    unitId: storedId("unit", owner, r.unit_id),
    round: r.round,
    outcome: checked(OUTCOMES, "usage_unit_attempts", r.event_id, "outcome", r.outcome),
    at: new Date(r.at),
  };
}

function toDecision(r: Selectable<UsageDecisionsTable>): DecisionFact {
  const owner = `usage_decisions ${r.event_id}`;
  return {
    eventId: storedId("event", owner, r.event_id),
    projectId: storedId("project", owner, r.project_id),
    decision: checked(DECISIONS, "usage_decisions", r.event_id, "decision", r.decision),
    entry: r.entry,
    failedEntries: parseStoredJson(
      StringArray,
      r.failed_entries,
      `usage_decisions ${r.event_id} failed_entries`,
    ),
    at: new Date(r.at),
  };
}

/** Narrow query shape shared by the tables scoped by project and change. */
type Scoped<Q> = {
  where(column: "project_id" | "change_id", op: "=", value: string): Q;
};

/** Applies the optional project and change filters of `q`. */
function scoped<Q extends Scoped<Q>>(query: Q, q: FactQuery, withChange = true): Q {
  let out = query;
  if (q.projectId !== undefined) out = out.where("project_id", "=", q.projectId);
  if (withChange && q.changeId !== undefined) out = out.where("change_id", "=", q.changeId);
  return out;
}

export function createFactRepository(db: Kysely<UsageDb>): FactRepository {
  const changeQuery = (q: FactQuery) =>
    scoped(
      db
        .selectFrom("usage_change_events")
        .selectAll()
        .where("at", ">=", q.from.getTime())
        .where("at", "<", q.to.getTime()),
      q,
    )
      .orderBy("at")
      .orderBy("event_id");

  const changes = async (q: FactQuery) => (await changeQuery(q).execute()).map(toChange);

  const requests = async (q: FactQuery) =>
    (
      await scoped(
        db
          .selectFrom("usage_requests")
          .selectAll()
          .where("opened_at", ">=", q.from.getTime())
          .where("opened_at", "<", q.to.getTime()),
        q,
      )
        .orderBy("opened_at")
        .orderBy("request_id")
        .execute()
    ).map(toRequest);

  const reviews = async (q: FactQuery) =>
    (
      await scoped(
        db
          .selectFrom("usage_reviews")
          .selectAll()
          .where("at", ">=", q.from.getTime())
          .where("at", "<", q.to.getTime()),
        q,
      )
        .orderBy("at")
        .orderBy("event_id")
        .execute()
    ).map(toReview);

  const attempts = async (q: FactQuery) =>
    (
      await scoped(
        db
          .selectFrom("usage_unit_attempts")
          .selectAll()
          .where("at", ">=", q.from.getTime())
          .where("at", "<", q.to.getTime()),
        q,
      )
        .orderBy("at")
        .orderBy("event_id")
        .execute()
    ).map(toAttempt);

  const decisions = async (q: FactQuery) =>
    (
      await scoped(
        db
          .selectFrom("usage_decisions")
          .selectAll()
          .where("at", ">=", q.from.getTime())
          .where("at", "<", q.to.getTime()),
        q,
        false,
      )
        .orderBy("at")
        .orderBy("event_id")
        .execute()
    ).map(toDecision);

  return {
    async list(q) {
      return {
        changes: await changes(q),
        requests: await requests(q),
        reviews: await reviews(q),
        attempts: await attempts(q),
        decisions: await decisions(q),
      };
    },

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

    async attemptsOfChange(changeId, since, limit) {
      const rows = await db
        .selectFrom("usage_unit_attempts")
        .selectAll()
        .where("change_id", "=", changeId)
        .where("at", ">=", since.getTime())
        .orderBy("at", "desc")
        .orderBy("event_id", "desc")
        .limit(limit + 1)
        .execute();
      return {
        attempts: rows.slice(0, limit).toReversed().map(toAttempt),
        truncated: rows.length > limit,
      };
    },

    async reviewsOfChange(changeId, since, limit) {
      const rows = await db
        .selectFrom("usage_reviews")
        .selectAll()
        .where("change_id", "=", changeId)
        .where("at", ">=", since.getTime())
        .orderBy("at", "desc")
        .orderBy("event_id", "desc")
        .limit(limit + 1)
        .execute();
      return {
        reviews: rows.slice(0, limit).toReversed().map(toReview),
        truncated: rows.length > limit,
      };
    },

    async mergedChangeIds(q) {
      const rows = await changeQuery(q).where("kind", "=", "merged").execute();
      return [
        ...new Set(
          rows.map((r) => storedId("change", `usage_change_events ${r.event_id}`, r.change_id)),
        ),
      ];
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
