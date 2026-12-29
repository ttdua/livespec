import { describe, expect, test } from "bun:test";
import { idOf, type ProjectId } from "@livespec/contracts";
import type { TurnRecord } from "../../src/domain/turn-record.ts";
import type { ActivityRow, SessionSubject } from "../../src/domain/values.ts";
import type { NewSession, SessionRepository } from "../../src/store/records.ts";
import type { SessionsTables } from "../../src/store/schema.ts";
import type { Kysely } from "kysely";

const project: ProjectId = idOf("project", "p1");
const change = (n: string): SessionSubject => ({ kind: "change", id: idOf("change", n) });
const shaping = (n: string): SessionSubject => ({ kind: "shaping", id: idOf("shaping", n) });
const at = (n: number) => new Date(Date.UTC(2026, 11, 14, 0, 0, n));

let counter = 0;
function newSession(over: Partial<NewSession> = {}): NewSession {
  counter += 1;
  return {
    id: idOf("session", `s${counter}`),
    projectId: project,
    subject: change("c1"),
    role: "main",
    generation: 1,
    taskId: "task-1",
    cwd: "/w",
    work: { kind: "main", phase: "build", areas: [], ui: false },
    phaseKind: "build",
    pack: null,
    priority: "normal",
    paused: false,
    createdAt: at(counter),
    ...over,
  };
}

const row = (seq: number, text = `row ${seq}`): ActivityRow => ({
  seq,
  kind: "message",
  text,
  at: at(seq),
});

const turnOf = (seq: number, over: Partial<TurnRecord> = {}): TurnRecord => ({
  seq,
  state: "completed",
  toolCalls: 1,
  failedToolCalls: 0,
  at: at(seq),
  ...over,
});

/** Behaviour every `SessionRepository` must satisfy; run against SQLite and the in-memory fake. */
export function describeSessionRepositoryContract(
  label: string,
  make: () => Promise<{
    repo: SessionRepository;
    /** Passed where the repository takes the caller's transaction. */
    trx: Kysely<SessionsTables>;
    dispose(): Promise<void>;
  }>,
): void {
  describe(`Repositories agree: ${label}`, () => {
    async function withRepo(
      f: (repo: SessionRepository, trx: Kysely<SessionsTables>) => Promise<void>,
    ): Promise<void> {
      const { repo, trx, dispose } = await make();
      try {
        await f(repo, trx);
      } finally {
        await dispose();
      }
    }

    test("an inserted session is pending and round-trips", () =>
      withRepo(async (repo) => {
        const s = newSession();
        const { session, added } = await repo.insert(s);
        expect(added).toBe(true);
        expect(session).toEqual({
          unitId: null,
          attempt: 1,
          triedModels: [],
          pin: null,
          ...s,
          roleKey: "main",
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
          holdAfter: null,
        });
        expect(await repo.find(s.id)).toEqual(session);
      }));

    test("a pack is stored with the session", () =>
      withRepo(async (repo) => {
        const pack = { versionId: "v1", phaseId: "build" };
        const { session } = await repo.insert(newSession({ pack }));
        expect(session.pack).toEqual(pack);
        expect((await repo.find(session.id))?.pack).toEqual(pack);
      }));

    test("a brief is stored with the session and absent otherwise", () =>
      withRepo(async (repo) => {
        const brief = {
          kind: "implementer",
          title: "T",
          files: ["a.ts"],
          truncated: true,
        } as const;
        const a = await repo.insert(newSession({ brief }));
        expect(a.session.brief).toEqual(brief);
        expect((await repo.find(a.session.id))?.brief).toEqual(brief);
        const b = await repo.insert(newSession({ role: "scout", generation: null }));
        expect("brief" in b.session).toBe(false);
        expect(await repo.find(b.session.id)).not.toHaveProperty("brief");
      }));

    test("a performance reviewer brief is stored with the session", () =>
      withRepo(async (repo) => {
        const brief = { kind: "reviewer", persona: "performance" } as const;
        const { session } = await repo.insert(newSession({ role: "reviewer", brief }));
        expect((await repo.find(session.id))?.brief).toEqual(brief);
      }));

    test("Dispatch facts survive", () =>
      withRepo(async (repo) => {
        const model = { agentId: idOf("agent", "a1"), modelId: "m/x" };
        const facts = {
          unitId: idOf("unit", "u-1"),
          attempt: 4,
          triedModels: [model],
          pin: { model, effort: "high" },
        } as const;
        const { session } = await repo.insert(newSession(facts));
        expect(session).toMatchObject(facts);
        expect(await repo.find(session.id)).toMatchObject(facts);
        const pin = { effort: "max" } as const;
        const unmodelled = await repo.insert(newSession({ generation: 2, pin }));
        expect((await repo.find(unmodelled.session.id))?.pin).toStrictEqual(pin);
      }));

    test("priority and paused are stored per subject and set for the whole subject", () =>
      withRepo(async (repo) => {
        const a = await repo.insert(newSession({ priority: "high" }));
        const b = await repo.insert(newSession({ role: "scout", generation: null }));
        const other = await repo.insert(newSession({ subject: change("c2") }));
        expect(a.session.priority).toBe("high");
        await repo.setSubjectPriority(change("c1"), "urgent");
        await repo.setSubjectPaused(change("c1"), true);
        for (const id of [a.session.id, b.session.id]) {
          const found = await repo.find(id);
          expect(found?.priority).toBe("urgent");
          expect(found?.paused).toBe(true);
        }
        expect((await repo.find(other.session.id))?.priority).toBe("normal");
        expect((await repo.find(other.session.id))?.paused).toBe(false);
        await repo.setSubjectPaused(change("c1"), false);
        expect((await repo.find(a.session.id))?.paused).toBe(false);
      }));

    test("find of an unknown id is undefined", () =>
      withRepo(async (repo) => {
        expect(await repo.find(idOf("session", "nope"))).toBeUndefined();
      }));

    test("insert is idempotent per subject, role and generation", () =>
      withRepo(async (repo) => {
        const first = await repo.insert(newSession());
        const second = await repo.insert(newSession());
        expect(second.added).toBe(false);
        expect(second.session.id).toBe(first.session.id);
        expect(await repo.listBySubject(change("c1"))).toHaveLength(1);
        const found = await repo.findByKey(change("c1"), "main", 1);
        expect(found?.id).toBe(first.session.id);
        expect(await repo.findByKey(change("c1"), "main", 2)).toBeUndefined();
      }));

    test("a stored id returns the stored session", () =>
      withRepo(async (repo) => {
        const first = await repo.insert(newSession({ role: "reviewer", generation: null }));
        const again = await repo.insert(
          newSession({ id: first.session.id, role: "scout", generation: null }),
        );
        expect(again).toStrictEqual({ session: first.session, added: false });
        expect(await repo.listBySubject(change("c1"))).toHaveLength(1);
      }));

    test("sessions without a generation are never merged", () =>
      withRepo(async (repo) => {
        const a = await repo.insert(newSession({ role: "scout", generation: null }));
        const b = await repo.insert(newSession({ role: "scout", generation: null }));
        expect(a.added && b.added).toBe(true);
        expect(await repo.listBySubject(change("c1"))).toHaveLength(2);
      }));

    test("a Shaping subject is stored apart from a change", () =>
      withRepo(async (repo) => {
        await repo.insert(newSession({ subject: shaping("sh1"), role: "shaping" }));
        await repo.insert(newSession());
        expect(await repo.listBySubject(shaping("sh1"))).toHaveLength(1);
        expect(await repo.listBySubject(change("c1"))).toHaveLength(1);
      }));

    test("setLaunch, setEffort and setState update the row", () =>
      withRepo(async (repo) => {
        const { session } = await repo.insert(newSession());
        const agentId = idOf("agent", "a1");
        await repo.setLaunch(session.id, {
          agentId,
          modelId: "m/x",
          effort: "medium",
          agentSessionId: "as-1",
          decisionId: "d-1",
        });
        await repo.setEffort(session.id, "high");
        await repo.setState(session.id, "idle", { warmUntil: at(100) });
        const found = await repo.find(session.id);
        expect(found?.model).toEqual({ agentId, modelId: "m/x" });
        expect(found?.effort).toBe("high");
        expect(found?.agentSessionId).toBe("as-1");
        expect(found?.decisionId).toBe("d-1");
        expect(found?.state).toBe("idle");
        expect(found?.warmUntil).toEqual(at(100));
        await repo.setState(session.id, "closed", { endedAt: at(200), endReason: "closed" });
        const ended = await repo.find(session.id);
        expect(ended?.endedAt).toEqual(at(200));
        expect(ended?.endReason).toBe("closed");
        expect(ended?.warmUntil).toEqual(at(100));
      }));

    test("setState can clear the warm time", () =>
      withRepo(async (repo) => {
        const { session } = await repo.insert(newSession());
        await repo.setState(session.id, "idle", { warmUntil: at(5) });
        await repo.setState(session.id, "running", { warmUntil: null });
        expect((await repo.find(session.id))?.warmUntil).toBeNull();
      }));

    test("a hold is set, kept by a state change and cleared", () =>
      withRepo(async (repo) => {
        const { session } = await repo.insert(newSession());
        await repo.setHold(session.id, 7);
        await repo.setState(session.id, "idle");
        expect((await repo.find(session.id))?.holdAfter).toBe(7);
        await repo.setHold(session.id, 0);
        expect((await repo.find(session.id))?.holdAfter).toBe(0);
        await repo.setHold(session.id, null);
        expect((await repo.find(session.id))?.holdAfter).toBeNull();
      }));

    test("a hold is restored only while it holds the written value", () =>
      withRepo(async (repo) => {
        const { session } = await repo.insert(newSession());
        const other = await repo.insert(newSession({ generation: 2 }));
        await repo.setHold(session.id, 7);
        await repo.setHold(other.session.id, 7);
        await repo.restoreHold(session.id, 7, 3);
        expect((await repo.find(session.id))?.holdAfter).toBe(3);
        await repo.restoreHold(session.id, 7, null);
        expect((await repo.find(session.id))?.holdAfter).toBe(3);
        await repo.setHold(session.id, null);
        await repo.restoreHold(session.id, 7, 3);
        expect((await repo.find(session.id))?.holdAfter).toBeNull();
        expect((await repo.find(other.session.id))?.holdAfter).toBe(7);
      }));

    test("listBySubject is in creation order", () =>
      withRepo(async (repo) => {
        const a = await repo.insert(newSession({ role: "scout", generation: null }));
        const b = await repo.insert(newSession({ role: "implementer", generation: null }));
        const ids = (await repo.listBySubject(change("c1"))).map((s) => s.id);
        expect(ids).toEqual([a.session.id, b.session.id]);
      }));

    test("sessions stored at the same instant are listed in insertion order", () =>
      withRepo(async (repo) => {
        const createdAt = at(1);
        for (const [n, id] of ["s-b", "s-a"].entries()) {
          await repo.insert(newSession({ id: idOf("session", id), generation: n + 1, createdAt }));
        }
        const ids = (await repo.listBySubject(change("c1"))).map((s) => s.id);
        expect(ids).toEqual([idOf("session", "s-b"), idOf("session", "s-a")]);
      }));

    test("the role key is the role for a main or Shaping session, else the task", () =>
      withRepo(async (repo) => {
        const main = await repo.insert(newSession());
        const shapingRole = await repo.insert(
          newSession({ subject: shaping("sh1"), role: "shaping" }),
        );
        const scout = await repo.insert(newSession({ role: "scout", generation: null }));
        const follower = await repo.insert(
          newSession({ role: "implementer", generation: null, roleKey: "task-0" }),
        );
        const stored = [main, shapingRole, scout, follower].map((r) => r.session.id);
        const keys = await Promise.all(stored.map(async (id) => (await repo.find(id))?.roleKey));
        expect(keys).toEqual(["main", "shaping", "task-1", "task-0"]);
      }));

    test("listLive holds starting, idle and running only", () =>
      withRepo(async (repo) => {
        const states = ["pending", "starting", "idle", "running", "closed", "failed"] as const;
        const ids = [];
        for (const state of states) {
          const { session } = await repo.insert(newSession({ generation: null }));
          await repo.setState(session.id, state);
          ids.push(session.id);
        }
        const live = (await repo.listLive()).map((s) => s.state);
        expect(live).toEqual(["starting", "idle", "running"]);
        const pending = await repo.listByStates(["pending", "failed"]);
        expect(pending.map((s) => s.state)).toEqual(["pending", "failed"]);
      }));

    test("Activity pages by sequence", () =>
      withRepo(async (repo) => {
        const { session } = await repo.insert(newSession());
        for (let n = 1; n <= 5; n++) await repo.appendActivity(session.id, row(n));
        const page = await repo.activity(session.id, 2, 2);
        expect(page.map((r) => r.seq)).toEqual([3, 4]);
        expect((await repo.activity(session.id, 0, 10)).map((r) => r.seq)).toEqual([1, 2, 3, 4, 5]);
        expect(await repo.activity(session.id, 5, 10)).toEqual([]);
        expect((await repo.lastActivity(session.id))?.seq).toBe(5);
      }));

    test("a row stored with summary and detail pages with its summary only", () =>
      withRepo(async (repo) => {
        const { session } = await repo.insert(newSession());
        const summary = {
          files: [{ path: "a.ts", added: 2, removed: 1 }],
          omittedDiffs: 0,
          outputBytes: 2,
          cut: false,
        };
        const detail = {
          diffs: [{ path: "a.ts", oldText: "one", newText: "two", cut: false }],
          omittedDiffs: 0,
          output: { text: "ok", cut: false },
        };
        await repo.appendActivity(session.id, { ...row(1), kind: "tool-call", summary }, detail);
        await repo.appendActivity(session.id, row(2));
        const stored = { ...row(1), kind: "tool-call" as const, summary };
        expect(await repo.activity(session.id, 0, 10)).toStrictEqual([stored, row(2)]);
        expect(await repo.latestActivity(session.id, { limit: 10 })).toStrictEqual([
          stored,
          row(2),
        ]);
        expect(await repo.lastActivity(session.id)).toStrictEqual(row(2));
        expect(await repo.activityDetail(session.id, 1)).toStrictEqual(detail);
        expect(await repo.activityDetail(session.id, 2)).toBeUndefined();
        expect(await repo.activityDetail(session.id, 3)).toBeUndefined();
      }));

    test("Newest rows first page", () =>
      withRepo(async (repo) => {
        const { session } = await repo.insert(newSession());
        for (let n = 1; n <= 5; n++) await repo.appendActivity(session.id, row(n));
        const seqs = async (q: { before?: number; limit: number }) =>
          (await repo.latestActivity(session.id, q)).map((r) => r.seq);
        expect(await seqs({ limit: 2 })).toEqual([4, 5]);
        expect(await seqs({ before: 4, limit: 2 })).toEqual([2, 3]);
        expect(await seqs({ before: 1, limit: 2 })).toEqual([]);
      }));

    test("activity of another session is not mixed in", () =>
      withRepo(async (repo) => {
        const a = await repo.insert(newSession());
        const b = await repo.insert(newSession({ generation: 2 }));
        await repo.appendActivity(a.session.id, row(1));
        expect(await repo.activity(b.session.id, 0, 10)).toEqual([]);
        expect(await repo.lastActivity(b.session.id)).toBeUndefined();
      }));

    test("appending raises the activity version, replacing a row too", () =>
      withRepo(async (repo) => {
        const { session } = await repo.insert(newSession());
        expect(await repo.appendActivity(session.id, row(1, "a"))).toBe(1);
        expect(await repo.appendActivity(session.id, row(1, "ab"))).toBe(2);
        expect((await repo.find(session.id))?.activityVersion).toBe(2);
        const rows = await repo.activity(session.id, 0, 10);
        expect(rows.map((r) => r.text)).toEqual(["ab"]);
      }));

    test("a trigger is saved once and decided once", () =>
      withRepo(async (repo) => {
        const { session } = await repo.insert(newSession());
        const inputId = idOf("input", "i1");
        const trigger = { kind: "phase", id: "build" } as const;
        await repo.saveTrigger({ inputId, sessionId: session.id, trigger });
        await repo.saveTrigger({
          inputId,
          sessionId: session.id,
          trigger: { kind: "gate", id: "other" },
        });
        expect((await repo.triggerOf(inputId))?.trigger).toEqual(trigger);
        expect((await repo.pendingMilestone(session.id))?.inputId).toBe(inputId);
        expect((await repo.triggerOf(inputId))?.decisionId).toBeNull();
        await repo.decideTriggers([inputId], "changed", at(9), "d-7");
        const decided = await repo.triggerOf(inputId);
        expect(decided?.outcome).toBe("changed");
        expect(decided?.decisionId).toBe("d-7");
        expect(decided?.decidedAt).toEqual(at(9));
        expect(await repo.pendingMilestone(session.id)).toBeUndefined();
      }));

    test("the pending milestone is the oldest undecided one", () =>
      withRepo(async (repo) => {
        const { session } = await repo.insert(newSession());
        const [i1, i2, i3] = ["i1", "i2", "i3"].map((n) => idOf("input", n));
        for (const [n, inputId] of [i1, i2, i3].entries()) {
          if (inputId === undefined) continue;
          await repo.saveTrigger({
            inputId,
            sessionId: session.id,
            trigger: { kind: "answer", id: `m${n}` },
          });
        }
        if (i1 === undefined) throw new Error("unreachable");
        await repo.decideTriggers([i1], "kept", at(1), null);
        expect((await repo.pendingMilestone(session.id))?.inputId).toBe(i2);
        expect(await repo.triggerOf(idOf("input", "none"))).toBeUndefined();
      }));

    test("a chat trigger is stored with no outcome", () =>
      withRepo(async (repo) => {
        const { session } = await repo.insert(newSession());
        const inputId = idOf("input", "c1");
        await repo.saveTrigger({
          inputId,
          sessionId: session.id,
          trigger: { kind: "chat", id: "c" },
        });
        const stored = await repo.triggerOf(inputId);
        expect(stored?.trigger).toEqual({ kind: "chat", id: "c" });
        expect(stored?.outcome).toBeNull();
        expect(stored?.decisionId).toBeNull();
        expect(stored?.decidedAt).toBeNull();
      }));

    test("undecidedTriggers lists non-milestone undecided triggers in enqueue order", () =>
      withRepo(async (repo) => {
        const { session } = await repo.insert(newSession());
        const other = await repo.insert(newSession({ generation: 2 }));
        const kinds = ["chat", "gate", "ci-failed", "instruction", "review-comment"] as const;
        for (const [n, kind] of kinds.entries()) {
          await repo.saveTrigger({
            inputId: idOf("input", `u${n}`),
            sessionId: session.id,
            trigger: { kind, id: `t${n}` },
          });
        }
        await repo.saveTrigger({
          inputId: idOf("input", "x"),
          sessionId: other.session.id,
          trigger: { kind: "chat", id: "x" },
        });
        await repo.decideTriggers([idOf("input", "u3")], "kept", at(1), null);
        const open = await repo.undecidedTriggers(session.id);
        expect(open.map((t) => t.trigger.id)).toEqual(["t0", "t2", "t4"]);
      }));

    test("a session is stored with the wait it inherits", () =>
      withRepo(async (repo) => {
        const { session } = await repo.insert(newSession({ holdAfter: 7 }));
        expect(session.holdAfter).toBe(7);
        expect((await repo.find(session.id))?.holdAfter).toBe(7);
      }));

    test("moveTriggers gives the undecided triggers of the listed Inputs to another session", () =>
      withRepo(async (repo, trx) => {
        const { session } = await repo.insert(newSession());
        const { session: next } = await repo.insert(newSession({ generation: 2 }));
        const ids = ["m1", "m2", "m3"].map((n) => idOf("input", n));
        for (const inputId of ids) {
          await repo.saveTrigger({
            inputId,
            sessionId: session.id,
            trigger: { kind: "chat", id: inputId },
          });
        }
        await repo.decideTriggers(ids.slice(0, 1), "kept", at(1), null);
        await repo.moveTriggers([], next.id, trx);
        await repo.moveTriggers(ids.slice(0, 2), next.id, trx);
        const owners = await Promise.all(
          ids.map(async (id) => (await repo.triggerOf(id))?.sessionId),
        );
        expect(owners).toEqual([session.id, next.id, session.id]);
      }));

    test("decideTriggers sets outcome, decision id and instant on every listed input", () =>
      withRepo(async (repo) => {
        const { session } = await repo.insert(newSession());
        const ids = ["d1", "d2", "d3"].map((n) => idOf("input", n));
        for (const [n, inputId] of ids.entries()) {
          await repo.saveTrigger({
            inputId,
            sessionId: session.id,
            trigger: { kind: "chat", id: `t${n}` },
          });
        }
        await repo.decideTriggers(ids.slice(0, 2), "changed", at(5), "d-9");
        for (const inputId of ids.slice(0, 2)) {
          const t = await repo.triggerOf(inputId);
          expect([t?.outcome, t?.decisionId, t?.decidedAt]).toEqual(["changed", "d-9", at(5)]);
        }
        expect((await repo.triggerOf(ids[2] ?? idOf("input", "none")))?.outcome).toBeNull();
      }));

    test("pendingMilestone ignores non-milestone kinds", () =>
      withRepo(async (repo) => {
        const { session } = await repo.insert(newSession());
        await repo.saveTrigger({
          inputId: idOf("input", "p1"),
          sessionId: session.id,
          trigger: { kind: "chat", id: "c" },
        });
        expect(await repo.pendingMilestone(session.id)).toBeUndefined();
        await repo.saveTrigger({
          inputId: idOf("input", "p2"),
          sessionId: session.id,
          trigger: { kind: "phase", id: "p" },
        });
        expect((await repo.pendingMilestone(session.id))?.inputId).toBe(idOf("input", "p2"));
      }));

    test("a saved turn reads back", () =>
      withRepo(async (repo) => {
        const { session } = await repo.insert(newSession());
        const failed = turnOf(1, { state: "failed", toolCalls: 3, failedToolCalls: 2 });
        const completed = turnOf(2);
        await repo.saveTurn(session.id, failed);
        await repo.saveTurn(session.id, completed);
        expect(await repo.latestTurns(session.id, 5)).toStrictEqual([failed, completed]);
      }));

    test("saving a turn again replaces it", () =>
      withRepo(async (repo) => {
        const { session } = await repo.insert(newSession());
        await repo.saveTurn(session.id, turnOf(1));
        const second = turnOf(1, {
          state: "interrupted",
          toolCalls: 4,
          failedToolCalls: 1,
          at: at(9),
        });
        await repo.saveTurn(session.id, second);
        expect(await repo.latestTurns(session.id, 5)).toStrictEqual([second]);
      }));

    test("latest turns leave out turns without a finished tool call", () =>
      withRepo(async (repo) => {
        const { session } = await repo.insert(newSession());
        expect(await repo.lastTurn(session.id)).toBeUndefined();
        for (let n = 1; n <= 7; n++) await repo.saveTurn(session.id, turnOf(n));
        await repo.saveTurn(session.id, turnOf(8, { toolCalls: 0 }));
        const latest = await repo.latestTurns(session.id, 5);
        expect(latest.map((t) => t.seq)).toEqual([3, 4, 5, 6, 7]);
        expect((await repo.lastTurn(session.id))?.seq).toBe(8);
      }));

    test("one running turn", () =>
      withRepo(async (repo) => {
        const { session } = await repo.insert(newSession());
        const other = await repo.insert(newSession({ generation: 2 }));
        const elsewhere = turnOf(1, { state: "running" });
        await repo.saveTurn(other.session.id, elsewhere);
        await repo.saveTurn(session.id, turnOf(1, { state: "running" }));
        await repo.saveTurn(session.id, turnOf(2, { state: "running" }));
        expect(await repo.latestTurns(session.id, 5)).toStrictEqual([
          turnOf(1, { state: "interrupted" }),
          turnOf(2, { state: "running" }),
        ]);
        expect(await repo.lastTurn(other.session.id)).toStrictEqual(elsewhere);
      }));

    test("saving an ended turn interrupts nothing", () =>
      withRepo(async (repo) => {
        const { session } = await repo.insert(newSession());
        await repo.saveTurn(session.id, turnOf(1, { state: "running" }));
        await repo.saveTurn(session.id, turnOf(2));
        const states = (await repo.latestTurns(session.id, 5)).map((t) => t.state);
        expect(states).toEqual(["running", "completed"]);
      }));

    test("interrupting running turns", () =>
      withRepo(async (repo) => {
        const { session } = await repo.insert(newSession());
        const other = await repo.insert(newSession({ generation: 2 }));
        const running = turnOf(2, { state: "running", toolCalls: 6, failedToolCalls: 4 });
        await repo.saveTurn(session.id, turnOf(1));
        await repo.saveTurn(session.id, running);
        await repo.saveTurn(other.session.id, running);
        await repo.interruptRunningTurns(session.id);
        expect(await repo.latestTurns(session.id, 5)).toStrictEqual([
          turnOf(1),
          { ...running, state: "interrupted" },
        ]);
        expect(await repo.lastTurn(other.session.id)).toStrictEqual(running);
      }));

    test("turns leave the activity alone", () =>
      withRepo(async (repo) => {
        const { session } = await repo.insert(newSession());
        await repo.saveTurn(session.id, turnOf(1));
        expect((await repo.find(session.id))?.activityVersion).toBe(0);
        expect(await repo.activity(session.id, 0, 10)).toEqual([]);
      }));
  });
}
