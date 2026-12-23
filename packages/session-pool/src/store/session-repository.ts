import type { OutboxTables } from "@livespec/store";
import { MILESTONE_KINDS, type SessionId } from "@livespec/contracts";
import { sql, type Kysely } from "kysely";
import { isLive } from "../domain/session.ts";
import type { TurnRecord } from "../domain/turn-record.ts";
import { POOL_SESSION_STATES, type PoolSessionState } from "../domain/values.ts";
import type { SessionRepository } from "./records.ts";
import { rowToActivity, rowToTrigger, rowToSession, rowToTurn, toIso } from "./rows.ts";
import type { SessionsTables } from "./schema.ts";

export type SessionsDb = OutboxTables & SessionsTables;

const LIVE_STATES = POOL_SESSION_STATES.filter(isLive);

/** Joins the caller's transaction when there is one. */
function inTransaction<T>(
  db: Kysely<SessionsDb>,
  write: (trx: Kysely<SessionsDb>) => Promise<T>,
): Promise<T> {
  return db.isTransaction ? write(db) : db.transaction().execute(write);
}

async function interruptRunning(db: Kysely<SessionsDb>, id: SessionId): Promise<void> {
  await db
    .updateTable("session_turns")
    .set({ state: "interrupted" })
    .where("session_id", "=", id)
    .where("state", "=", "running")
    .execute();
}

async function upsertTurn(db: Kysely<SessionsDb>, id: SessionId, turn: TurnRecord): Promise<void> {
  const values = {
    state: turn.state,
    tool_calls: turn.toolCalls,
    failed_tool_calls: turn.failedToolCalls,
    report: turn.report?.text ?? null,
    report_cut: turn.report?.cut === true ? 1 : 0,
    at: toIso(turn.at),
  };
  await db
    .insertInto("session_turns")
    .values({ session_id: id, seq: turn.seq, ...values })
    .onConflict((oc) => oc.columns(["session_id", "seq"]).doUpdateSet(values))
    .execute();
}

export function sqliteSessionRepository(db: Kysely<SessionsDb>): SessionRepository {
  const find: SessionRepository["find"] = async (id) => {
    const r = await db.selectFrom("sessions").selectAll().where("id", "=", id).executeTakeFirst();
    return r === undefined ? undefined : rowToSession(r);
  };
  const byStates = async (states: readonly PoolSessionState[]) => {
    const rows = await db
      .selectFrom("sessions")
      .selectAll()
      .where("state", "in", [...states])
      .orderBy("created_at")
      .orderBy("id")
      .execute();
    return rows.map(rowToSession);
  };

  return {
    async insert(s) {
      const inserted = await db
        .insertInto("sessions")
        .values({
          id: s.id,
          project_id: s.projectId,
          subject_kind: s.subject.kind,
          subject_id: s.subject.id,
          role: s.role,
          generation: s.generation,
          task_id: s.taskId,
          cwd: s.cwd,
          work: JSON.stringify(s.work),
          phase_kind: s.phaseKind,
          pack: s.pack === null ? null : JSON.stringify(s.pack),
          brief: s.brief === undefined ? null : JSON.stringify(s.brief),
          priority: s.priority,
          paused: s.paused ? 1 : 0,
          state: "pending",
          created_at: toIso(s.createdAt),
        })
        // Only the subject key dedupes; an id collision must surface as an error.
        .onConflict((oc) =>
          oc.columns(["subject_kind", "subject_id", "role", "generation"]).doNothing(),
        )
        .returning("id")
        .executeTakeFirst();
      if (inserted !== undefined) {
        const session = await find(s.id);
        if (session === undefined) throw new Error(`session ${s.id} vanished after insert`);
        return { session, added: true };
      }
      if (s.generation === null) throw new Error(`session ${s.id} is already stored`);
      const existing = await db
        .selectFrom("sessions")
        .selectAll()
        .where("subject_kind", "=", s.subject.kind)
        .where("subject_id", "=", s.subject.id)
        .where("role", "=", s.role)
        .where("generation", "=", s.generation)
        .executeTakeFirstOrThrow();
      return { session: rowToSession(existing), added: false };
    },

    async findByKey(subject, role, generation) {
      const r = await db
        .selectFrom("sessions")
        .selectAll()
        .where("subject_kind", "=", subject.kind)
        .where("subject_id", "=", subject.id)
        .where("role", "=", role)
        .where("generation", "=", generation)
        .executeTakeFirst();
      return r === undefined ? undefined : rowToSession(r);
    },

    find,

    async setState(id, state, patch) {
      await db
        .updateTable("sessions")
        .set({
          state,
          ...(patch?.warmUntil === undefined
            ? {}
            : { warm_until: patch.warmUntil === null ? null : toIso(patch.warmUntil) }),
          ...(patch?.endedAt === undefined ? {} : { ended_at: toIso(patch.endedAt) }),
          ...(patch?.endReason === undefined ? {} : { end_reason: patch.endReason }),
        })
        .where("id", "=", id)
        .execute();
    },

    async setLaunch(id, f) {
      await db
        .updateTable("sessions")
        .set({
          agent_id: f.agentId,
          model_id: f.modelId,
          effort: f.effort,
          agent_session_id: f.agentSessionId,
          decision_id: f.decisionId,
        })
        .where("id", "=", id)
        .execute();
    },

    async setEffort(id, effort) {
      await db.updateTable("sessions").set({ effort }).where("id", "=", id).execute();
    },

    async setSubjectPriority(subject, priority) {
      await db
        .updateTable("sessions")
        .set({ priority })
        .where("subject_kind", "=", subject.kind)
        .where("subject_id", "=", subject.id)
        .execute();
    },

    async setSubjectPaused(subject, paused) {
      await db
        .updateTable("sessions")
        .set({ paused: paused ? 1 : 0 })
        .where("subject_kind", "=", subject.kind)
        .where("subject_id", "=", subject.id)
        .execute();
    },

    async listBySubject(subject) {
      const rows = await db
        .selectFrom("sessions")
        .selectAll()
        .where("subject_kind", "=", subject.kind)
        .where("subject_id", "=", subject.id)
        .orderBy("created_at")
        .orderBy("id")
        .execute();
      return rows.map(rowToSession);
    },

    listLive: () => byStates(LIVE_STATES),
    listByStates: byStates,

    async appendActivity(id, row) {
      // One transaction: the row and the version bump land together, whoever calls.
      const write = async (trx: Kysely<SessionsDb>) => {
        await trx
          .insertInto("session_activity")
          .values({
            session_id: id,
            seq: row.seq,
            kind: row.kind,
            text: row.text,
            at: toIso(row.at),
          })
          .onConflict((oc) =>
            oc.columns(["session_id", "seq"]).doUpdateSet({ kind: row.kind, text: row.text }),
          )
          .execute();
        const updated = await trx
          .updateTable("sessions")
          .set({ activity_version: sql<number>`activity_version + 1` })
          .where("id", "=", id)
          .returning("activity_version")
          .executeTakeFirstOrThrow();
        return updated.activity_version;
      };
      return inTransaction(db, write);
    },

    async lastActivity(id) {
      const r = await db
        .selectFrom("session_activity")
        .selectAll()
        .where("session_id", "=", id)
        .orderBy("seq", "desc")
        .limit(1)
        .executeTakeFirst();
      return r === undefined ? undefined : rowToActivity(r);
    },

    async activity(id, after, limit) {
      const rows = await db
        .selectFrom("session_activity")
        .selectAll()
        .where("session_id", "=", id)
        .where("seq", ">", after)
        .orderBy("seq")
        .limit(limit)
        .execute();
      return rows.map(rowToActivity);
    },

    saveTurn: (id, turn) =>
      inTransaction(db, async (trx) => {
        if (turn.state === "running") await interruptRunning(trx, id);
        await upsertTurn(trx, id, turn);
      }),

    async lastTurn(id) {
      const r = await db
        .selectFrom("session_turns")
        .selectAll()
        .where("session_id", "=", id)
        .orderBy("seq", "desc")
        .limit(1)
        .executeTakeFirst();
      return r === undefined ? undefined : rowToTurn(r);
    },

    async latestTurns(id, limit) {
      const rows = await db
        .selectFrom("session_turns")
        .selectAll()
        .where("session_id", "=", id)
        .where((eb) => eb.or([eb("tool_calls", ">", 0), eb("report", "is not", null)]))
        .orderBy("seq", "desc")
        .limit(limit)
        .execute();
      return rows.toReversed().map(rowToTurn);
    },

    interruptRunningTurns: (id) => interruptRunning(db, id),

    async saveTrigger(t) {
      await db
        .insertInto("session_effort_triggers")
        .values({
          input_id: t.inputId,
          session_id: t.sessionId,
          kind: t.trigger.kind,
          trigger_id: t.trigger.id,
        })
        .onConflict((oc) => oc.doNothing())
        .execute();
    },

    async decideTriggers(inputIds, outcome, at, decisionId) {
      if (inputIds.length === 0) return;
      await db
        .updateTable("session_effort_triggers")
        .set({ outcome, decided_at: toIso(at), decision_id: decisionId })
        .where("input_id", "in", inputIds)
        .execute();
    },

    async triggerOf(inputId) {
      const r = await db
        .selectFrom("session_effort_triggers")
        .selectAll()
        .where("input_id", "=", inputId)
        .executeTakeFirst();
      return r === undefined ? undefined : rowToTrigger(r);
    },

    async undecidedTriggers(sessionId) {
      const rows = await db
        .selectFrom("session_effort_triggers")
        .selectAll()
        .where("session_id", "=", sessionId)
        .where("outcome", "is", null)
        .where("kind", "not in", MILESTONE_KINDS)
        .orderBy(sql`rowid`)
        .execute();
      return rows.map(rowToTrigger);
    },

    async pendingMilestone(sessionId) {
      const r = await db
        .selectFrom("session_effort_triggers")
        .selectAll()
        .where("session_id", "=", sessionId)
        .where("outcome", "is", null)
        .where("kind", "in", MILESTONE_KINDS)
        .orderBy(sql`rowid`)
        .limit(1)
        .executeTakeFirst();
      return r === undefined ? undefined : rowToTrigger(r);
    },
  };
}
