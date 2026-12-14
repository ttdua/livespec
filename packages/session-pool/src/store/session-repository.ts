import type { OutboxTables } from "@livespec/store";
import { sql, type Kysely } from "kysely";
import { isLive } from "../domain/session.ts";
import { POOL_SESSION_STATES, type PoolSessionState } from "../domain/values.ts";
import type { SessionRepository } from "./records.ts";
import { rowToActivity, rowToMilestone, rowToSession, toIso } from "./rows.ts";
import type { SessionsTables } from "./schema.ts";

export type SessionsDb = OutboxTables & SessionsTables;

const LIVE_STATES = POOL_SESSION_STATES.filter(isLive);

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
      // Join the caller's transaction when there is one.
      return db.isTransaction ? write(db) : db.transaction().execute(write);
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

    async saveMilestone(m) {
      await db
        .insertInto("session_milestones")
        .values({
          input_id: m.inputId,
          session_id: m.sessionId,
          kind: m.milestone.kind,
          milestone_id: m.milestone.id,
        })
        .onConflict((oc) => oc.doNothing())
        .execute();
    },

    async decideMilestone(inputId, outcome, at, decisionId) {
      await db
        .updateTable("session_milestones")
        .set({ outcome, decided_at: toIso(at), decision_id: decisionId })
        .where("input_id", "=", inputId)
        .execute();
    },

    async milestoneOf(inputId) {
      const r = await db
        .selectFrom("session_milestones")
        .selectAll()
        .where("input_id", "=", inputId)
        .executeTakeFirst();
      return r === undefined ? undefined : rowToMilestone(r);
    },

    async pendingMilestone(sessionId) {
      const r = await db
        .selectFrom("session_milestones")
        .selectAll()
        .where("session_id", "=", sessionId)
        .where("outcome", "is", null)
        .orderBy(sql`rowid`)
        .limit(1)
        .executeTakeFirst();
      return r === undefined ? undefined : rowToMilestone(r);
    },
  };
}
