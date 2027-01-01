import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { idOf, type RequestKind } from "@livespec/contracts";
import type { Request, RequestContent, RequestRound } from "../../src/domain/request.ts";
import type { RequestRepository } from "../../src/server/ports.ts";

type Setup = () => Promise<{ repo: RequestRepository; dispose: () => Promise<void> }>;

const P1 = idOf("project", "p1");
const C1 = idOf("change", "c1");
const U1 = idOf("unit", "u1");

export const contractContent: RequestContent = {
  ask: "Which address?",
  whyNow: "Blocks the build",
  evidence: [{ kind: "document", id: "d1", version: 1 }],
  options: [{ id: "a", label: "Socket", consequence: "uses socket", recommended: true }],
  ifNotAnswered: { blocking: true, onLater: "waits" },
  briefing: [{ text: "claim", evidence: [{ kind: "document", id: "d1", version: 1 }] }],
  allowOwnAnswer: false,
};

export function requestOf(raw: string, overrides: Partial<Request> = {}): Request {
  return {
    id: idOf("request", raw),
    projectId: P1,
    kind: "question",
    subject: { kind: "change", changeId: C1 },
    origin: { phaseId: "define", phaseKind: "specify", iteration: 1 },
    asker: idOf("session", "s1"),
    content: contractContent,
    state: { stage: "open", awaitingRevision: false },
    round: 1,
    revision: 1,
    version: 1,
    openedAt: new Date(1000),
    ...overrides,
  };
}

export const roundOf = (round = 1, over: Partial<RequestRound> = {}): RequestRound => ({
  round,
  content: contractContent,
  outcome: "open",
  ...over,
});

const gate = (raw: string, kind: RequestKind, phaseId: string, iteration: number, at = 1000) =>
  requestOf(raw, {
    kind,
    origin: { phaseId, phaseKind: "plan", iteration },
    openedAt: new Date(at),
  });

const ids = (rs: readonly Request[]) => rs.map((r) => r.id as string);

export function describeRequestRepositoryContract(label: string, setup: Setup): void {
  describe(`request repository contract: ${label}`, () => {
    let repo: RequestRepository;
    let dispose: () => Promise<void>;
    beforeEach(async () => {
      ({ repo, dispose } = await setup());
    });
    afterEach(() => dispose());

    test("insert and get round-trip every state", async () => {
      const full = requestOf("a", {
        subject: { kind: "change", changeId: C1, unitId: U1 },
        origin: {
          phaseId: "build",
          phaseKind: "build",
          iteration: 2,
          unitId: U1,
          attempt: 3,
          sessionId: idOf("session", "s9"),
        },
      });
      const answered = requestOf("b", {
        state: {
          stage: "answered",
          answer: {
            optionId: "a",
            ownAnswer: "mine",
            notes: "n",
            comments: [{ target: "t", text: "x" }],
            at: new Date(5000),
            actor: "user",
          },
        },
      });
      const withdrawn = requestOf("c", {
        subject: { kind: "shaping", shapingId: idOf("shaping", "sh1") },
        origin: {},
        state: { stage: "withdrawn", reason: "gone", at: new Date(6000) },
      });
      const sentBack = requestOf("d", {
        kind: "shaping-review",
        subject: { kind: "shaping", shapingId: idOf("shaping", "sh1") },
        origin: {},
        state: { stage: "changes-requested", at: new Date(7000) },
      });
      for (const r of [full, answered, withdrawn, sentBack]) await repo.insert(r, roundOf());
      expect(await repo.get(sentBack.id)).toEqual(sentBack);
      expect(await repo.get(full.id)).toEqual(full);
      expect(await repo.get(answered.id)).toEqual(answered);
      expect(await repo.get(withdrawn.id)).toEqual(withdrawn);
      expect(await repo.get(idOf("request", "zz"))).toBeUndefined();
    });

    test("a duplicate id or key rejects; byKey finds by project and key", async () => {
      await repo.insert(requestOf("a"), roundOf(), "k1");
      await expect(repo.insert(requestOf("a"), roundOf())).rejects.toThrow();
      await expect(repo.insert(requestOf("b"), roundOf(), "k1")).rejects.toThrow();
      expect((await repo.byKey(P1, "k1"))?.id).toBe(idOf("request", "a"));
      expect(await repo.byKey(P1, "other")).toBeUndefined();
      expect(await repo.byKey(idOf("project", "p2"), "k1")).toBeUndefined();
    });

    test("byChangeKey finds by change and key", async () => {
      await repo.insert(requestOf("a"), roundOf(), "k1");
      expect((await repo.byChangeKey(C1, "k1"))?.id).toBe(idOf("request", "a"));
      expect(await repo.byChangeKey(C1, "other")).toBeUndefined();
      expect(await repo.byChangeKey(idOf("change", "c9"), "k1")).toBeUndefined();
    });

    test("save with a stale version returns false and writes nothing", async () => {
      await repo.insert(requestOf("a"), roundOf());
      const next = requestOf("a", { version: 2, round: 2 });
      expect(await repo.save(next, 5)).toBe(false);
      expect((await repo.get(next.id))?.version).toBe(1);
      expect(await repo.save(next, 1)).toBe(true);
      expect(await repo.get(next.id)).toEqual(next);
    });

    test("putRound inserts or replaces; rounds come ordered", async () => {
      const r = requestOf("a");
      await repo.insert(r, roundOf(1));
      await repo.putRound(r.id, roundOf(3, { outcome: "answered", at: new Date(9) }));
      await repo.putRound(
        r.id,
        roundOf(1, {
          outcome: "changes-requested",
          notes: "fix",
          comments: [{ target: "t", text: "c" }],
          at: new Date(7),
        }),
      );
      await repo.putRound(r.id, roundOf(2));
      const rounds = await repo.rounds(r.id);
      expect(rounds.map((x) => x.round)).toEqual([1, 2, 3]);
      expect(rounds[0]).toEqual(
        roundOf(1, {
          outcome: "changes-requested",
          notes: "fix",
          comments: [{ target: "t", text: "c" }],
          at: new Date(7),
        }),
      );
      expect(rounds[2]?.outcome).toBe("answered");
    });

    test("Comment stored before labels", async () => {
      const request = requestOf("a");
      await repo.insert(request, roundOf());
      const comments = [
        { target: "requirement/d-1", text: "Name the limit" },
        { target: "requirement/d-2", label: "Per-IP cap", text: "Say the window" },
      ];
      await repo.putRound(request.id, roundOf(1, { outcome: "changes-requested", comments }));
      const [round] = await repo.rounds(request.id);
      expect(round?.comments).toStrictEqual(comments);
    });

    test("appendMessage numbers 1..n per request", async () => {
      const a = requestOf("a");
      const b = requestOf("b");
      await repo.insert(a, roundOf());
      await repo.insert(b, roundOf());
      const m = (text: string) => ({ author: "user" as const, text, at: new Date(10) });
      expect((await repo.appendMessage(a.id, m("one"))).seq).toBe(1);
      expect((await repo.appendMessage(a.id, m("two"))).seq).toBe(2);
      expect((await repo.appendMessage(b.id, m("other"))).seq).toBe(1);
      expect((await repo.thread(a.id)).map((x) => [x.seq, x.text])).toEqual([
        [1, "one"],
        [2, "two"],
      ]);
      expect(await repo.thread(idOf("request", "none"))).toEqual([]);
    });

    test("listWaiting is open, not awaiting, oldest first", async () => {
      await repo.insert(requestOf("late", { openedAt: new Date(3000) }), roundOf());
      await repo.insert(requestOf("b", { openedAt: new Date(1000) }), roundOf());
      await repo.insert(requestOf("a", { openedAt: new Date(1000) }), roundOf());
      await repo.insert(
        requestOf("wait", { state: { stage: "open", awaitingRevision: true } }),
        roundOf(),
      );
      await repo.insert(
        requestOf("done", { state: { stage: "withdrawn", reason: "r", at: new Date(1) } }),
        roundOf(),
      );
      await repo.insert(requestOf("other", { projectId: idOf("project", "p2") }), roundOf());
      await repo.insert(
        requestOf("sent-back", { state: { stage: "changes-requested", at: new Date(1) } }),
        roundOf(),
      );
      expect(ids(await repo.listWaiting(P1))).toEqual(["a", "b", "late"]);
    });

    test("listByItem: change includes unit requests and every state; unit only its own", async () => {
      await repo.insert(requestOf("c-open", { openedAt: new Date(1) }), roundOf());
      await repo.insert(
        requestOf("c-unit", {
          subject: { kind: "change", changeId: C1, unitId: U1 },
          openedAt: new Date(2),
        }),
        roundOf(),
      );
      await repo.insert(
        requestOf("c-unit2", {
          subject: { kind: "change", changeId: C1, unitId: idOf("unit", "u2") },
          openedAt: new Date(3),
        }),
        roundOf(),
      );
      await repo.insert(
        requestOf("c-gone", {
          state: { stage: "withdrawn", reason: "r", at: new Date(1) },
          openedAt: new Date(4),
        }),
        roundOf(),
      );
      await repo.insert(
        requestOf("other-change", {
          subject: { kind: "change", changeId: idOf("change", "c2") },
        }),
        roundOf(),
      );
      await repo.insert(
        requestOf("shape", {
          subject: { kind: "shaping", shapingId: idOf("shaping", "sh1") },
          origin: {},
          openedAt: new Date(5),
        }),
        roundOf(),
      );
      expect(ids(await repo.listByItem(P1, { kind: "change", changeId: C1 }))).toEqual([
        "c-open",
        "c-unit",
        "c-unit2",
        "c-gone",
      ]);
      expect(ids(await repo.listByItem(P1, { kind: "unit", changeId: C1, unitId: U1 }))).toEqual([
        "c-unit",
      ]);
      expect(
        ids(await repo.listByItem(P1, { kind: "shaping", shapingId: idOf("shaping", "sh1") })),
      ).toEqual(["shape"]);
    });

    test("openGate and gates select by origin", async () => {
      await repo.insert(gate("g1", "plan-gate", "plan", 1, 1), roundOf());
      await repo.insert(
        requestOf("g1-done", {
          ...gate("g1-done", "plan-gate", "plan", 1, 2),
          state: { stage: "withdrawn", reason: "r", at: new Date(1) },
        }),
        roundOf(),
      );
      await repo.insert(gate("g2", "plan-gate", "plan", 2, 3), roundOf());
      await repo.insert(gate("d1", "define-gate", "plan", 1, 4), roundOf());
      await repo.insert(gate("q1", "question", "plan", 1, 5), roundOf());
      expect((await repo.openGate("plan-gate", C1, "plan", 1))?.id).toBe(idOf("request", "g1"));
      expect(await repo.openGate("ship-gate", C1, "plan", 1)).toBeUndefined();
      expect(await repo.openGate("plan-gate", C1, "plan", 9)).toBeUndefined();
      expect(ids(await repo.gates(C1, "plan", 1))).toEqual(["g1", "g1-done", "d1"]);
      expect(await repo.gates(C1, "plan", 7)).toEqual([]);
    });

    test("openByChange lists only open requests of the change", async () => {
      await repo.insert(requestOf("a", { openedAt: new Date(2) }), roundOf());
      await repo.insert(
        requestOf("w", { state: { stage: "open", awaitingRevision: true }, openedAt: new Date(1) }),
        roundOf(),
      );
      await repo.insert(
        requestOf("x", { state: { stage: "withdrawn", reason: "r", at: new Date(1) } }),
        roundOf(),
      );
      await repo.insert(
        requestOf("o", { subject: { kind: "change", changeId: idOf("change", "c2") } }),
        roundOf(),
      );
      expect(ids(await repo.openByChange(C1))).toEqual(["w", "a"]);
    });

    test("openBlocking excludes non-blocking and awaiting", async () => {
      const soft = { ...contractContent, ifNotAnswered: { blocking: false, onLater: "ok" } };
      await repo.insert(requestOf("hard", { openedAt: new Date(2) }), roundOf());
      await repo.insert(requestOf("soft", { content: soft }), roundOf());
      await repo.insert(
        requestOf("wait", { state: { stage: "open", awaitingRevision: true } }),
        roundOf(),
      );
      await repo.insert(
        requestOf("done", { state: { stage: "withdrawn", reason: "r", at: new Date(1) } }),
        roundOf(),
      );
      expect(ids(await repo.openBlocking(P1))).toEqual(["hard"]);
    });
  });
}
