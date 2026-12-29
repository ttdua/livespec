import { isMilestoneKind, type InputId, type SessionId } from "@livespec/contracts";
import { roleKeyOf } from "../../src/domain/role.ts";
import { isLive } from "../../src/domain/session.ts";
import type { TurnRecord } from "../../src/domain/turn-record.ts";
import type { ActivityRow } from "../../src/domain/values.ts";
import type { ToolDetail } from "../../src/domain/tool-detail.ts";
import type {
  NewSession,
  SessionRecord,
  SessionRepository,
  StoredTrigger,
} from "../../src/store/records.ts";

/** In-memory `SessionRepository`; passes the same contract suite as the SQLite one. */
export function inMemorySessionRepository(): SessionRepository {
  const sessions = new Map<SessionId, SessionRecord>();
  const activity = new Map<SessionId, ActivityRow[]>();
  const details = new Map<string, ToolDetail>();
  const triggers = new Map<InputId, StoredTrigger>();
  const turns = new Map<SessionId, TurnRecord[]>();

  const turnsOf = (id: SessionId): readonly TurnRecord[] =>
    (turns.get(id) ?? []).toSorted((a, b) => a.seq - b.seq);
  const interruptRunning = (id: SessionId): void => {
    turns.set(
      id,
      turnsOf(id).map((t) => (t.state === "running" ? { ...t, state: "interrupted" } : t)),
    );
  };

  const update = (id: SessionId, patch: Partial<SessionRecord>): void => {
    const s = sessions.get(id);
    if (s !== undefined) sessions.set(id, { ...s, ...patch });
  };
  const ordered = (list: readonly SessionRecord[]) =>
    list.toSorted(
      (a, b) =>
        a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    );
  const all = () => [...sessions.values()];
  const sameSubject = (s: SessionRecord, subject: SessionRecord["subject"]): boolean =>
    s.subject.kind === subject.kind && s.subject.id === subject.id;

  const fresh = (s: NewSession): SessionRecord => ({
    unitId: null,
    attempt: 1,
    triedModels: [],
    pin: null,
    ...s,
    roleKey: s.roleKey ?? roleKeyOf(s.role, s.taskId),
    decisionId: null,
    agentId: null,
    model: null,
    effort: null,
    agentSessionId: null,
    state: "pending",
    warmUntil: null,
    activityVersion: 0,
    endedAt: null,
    endReason: null,
    holdAfter: s.holdAfter ?? null,
  });

  const byKey = (
    subject: SessionRecord["subject"],
    role: SessionRecord["role"],
    generation: number,
  ): SessionRecord | undefined =>
    all().find(
      (s) =>
        s.subject.kind === subject.kind &&
        s.subject.id === subject.id &&
        s.role === role &&
        s.generation === generation,
    );

  return {
    async insert(s) {
      const existing =
        sessions.get(s.id) ??
        (s.generation === null ? undefined : byKey(s.subject, s.role, s.generation));
      if (existing !== undefined) return { session: existing, added: false };
      const session = fresh(s);
      sessions.set(s.id, session);
      return { session, added: true };
    },
    findByKey: async (subject, role, generation) => byKey(subject, role, generation),
    find: async (id) => sessions.get(id),
    async setState(id, state, patch) {
      update(id, {
        state,
        ...(patch?.warmUntil === undefined ? {} : { warmUntil: patch.warmUntil }),
        ...(patch?.endedAt === undefined ? {} : { endedAt: patch.endedAt }),
        ...(patch?.endReason === undefined ? {} : { endReason: patch.endReason }),
      });
    },
    async setLaunch(id, f) {
      update(id, {
        agentId: f.agentId,
        model: { agentId: f.agentId, modelId: f.modelId },
        effort: f.effort,
        agentSessionId: f.agentSessionId,
        decisionId: f.decisionId,
      });
    },
    async setEffort(id, effort) {
      update(id, { effort });
    },
    async setHold(id, after) {
      update(id, { holdAfter: after });
    },
    async restoreHold(id, written, previous) {
      if (sessions.get(id)?.holdAfter === written) update(id, { holdAfter: previous });
    },
    async setSubjectPriority(subject, priority) {
      for (const s of all()) if (sameSubject(s, subject)) update(s.id, { priority });
    },
    async setSubjectPaused(subject, paused) {
      for (const s of all()) if (sameSubject(s, subject)) update(s.id, { paused });
    },
    async listBySubject(subject) {
      return all()
        .filter((s) => sameSubject(s, subject))
        .toSorted((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    },
    listLive: async () => ordered(all().filter((s) => isLive(s.state))),
    listByStates: async (states) => ordered(all().filter((s) => states.includes(s.state))),
    async appendActivity(id, row, detail) {
      const key = `${id}/${row.seq}`;
      if (detail === undefined) details.delete(key);
      else details.set(key, detail);
      const rows = activity.get(id) ?? [];
      const at = rows.findIndex((r) => r.seq === row.seq);
      if (at >= 0) rows[at] = { ...row, at: rows[at]?.at ?? row.at };
      else rows.push(row);
      activity.set(id, rows);
      const version = (sessions.get(id)?.activityVersion ?? 0) + 1;
      update(id, { activityVersion: version });
      return version;
    },
    async lastActivity(id) {
      return (activity.get(id) ?? []).toSorted((a, b) => b.seq - a.seq)[0];
    },
    async activity(id, after, limit) {
      return (activity.get(id) ?? [])
        .filter((r) => r.seq > after)
        .toSorted((a, b) => a.seq - b.seq)
        .slice(0, limit);
    },
    async latestActivity(id, q) {
      return (activity.get(id) ?? [])
        .filter((r) => q.before === undefined || r.seq < q.before)
        .toSorted((a, b) => a.seq - b.seq)
        .slice(-q.limit);
    },
    activityDetail: async (id, seq) => details.get(`${id}/${seq}`),
    async saveTurn(id, turn) {
      if (turn.state === "running") interruptRunning(id);
      turns.set(id, [...turnsOf(id).filter((t) => t.seq !== turn.seq), turn]);
    },
    lastTurn: async (id) => turnsOf(id).at(-1),
    async latestTurns(id, limit) {
      return turnsOf(id)
        .filter((t) => t.toolCalls > 0)
        .slice(-limit);
    },
    async interruptRunningTurns(id) {
      interruptRunning(id);
    },

    async saveTrigger(t) {
      if (triggers.has(t.inputId)) return;
      triggers.set(t.inputId, { ...t, outcome: null, decidedAt: null, decisionId: null });
    },
    async decideTriggers(inputIds, outcome, at, decisionId) {
      for (const inputId of inputIds) {
        const t = triggers.get(inputId);
        if (t !== undefined) triggers.set(inputId, { ...t, outcome, decidedAt: at, decisionId });
      }
    },
    async moveTriggers(ids, to) {
      for (const inputId of ids) {
        const t = triggers.get(inputId);
        if (t !== undefined && t.outcome === null) triggers.set(inputId, { ...t, sessionId: to });
      }
    },
    triggerOf: async (inputId) => triggers.get(inputId),
    async undecidedTriggers(sessionId) {
      return [...triggers.values()].filter(
        (t) => t.sessionId === sessionId && t.outcome === null && !isMilestoneKind(t.trigger.kind),
      );
    },
    async pendingMilestone(sessionId) {
      return [...triggers.values()].find(
        (t) => t.sessionId === sessionId && t.outcome === null && isMilestoneKind(t.trigger.kind),
      );
    },
  };
}
