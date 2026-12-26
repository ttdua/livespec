import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import type { Reference } from "@livespec/references";
import type { RedirectTarget } from "../../src/domain/clarification.ts";
import type { NewChatMessage } from "../../src/domain/message.ts";
import type { ChatStore } from "../../src/ports.ts";

type Setup = () => Promise<{ store: ChatStore; dispose: () => Promise<void> }>;

const P1 = idOf("project", "p1");
const P2 = idOf("project", "p2");
const C1 = idOf("change", "c1");

export function newMessage(key: string, over: Partial<NewChatMessage> = {}): NewChatMessage {
  return {
    projectId: P1,
    author: "user",
    text: `text ${key}`,
    references: [],
    widgets: [],
    key,
    at: new Date(1000),
    ...over,
  };
}

const ATTACH: RedirectTarget = { decision: "attach", changeId: C1 };
const CHOICES: readonly RedirectTarget[] = [
  ATTACH,
  { decision: "shape", shapingId: idOf("shaping", "sh-1") },
  { decision: "shape", title: "Login limits" },
  { decision: "reply" },
];

/** Asks about `messageId` for `attempt` with every kind of choice. */
const ask = (store: ChatStore, messageId: string, attempt = 2, projectId = P1) =>
  store.insertQuestion(
    newMessage(`clarify:${messageId}:${attempt}`, { projectId, author: "orchestrator" }),
    { messageId, attempt, choices: CHOICES },
  );

export function describeChatStoreContract(label: string, setup: Setup): void {
  describe(`chat store contract: ${label}`, () => {
    let store: ChatStore;
    let dispose: () => Promise<void>;
    beforeEach(async () => {
      ({ store, dispose } = await setup());
    });
    afterEach(() => dispose());

    test("Sequence numbers are per project", async () => {
      const a = await store.insert(newMessage("a"));
      const b = await store.insert(newMessage("b"));
      const c = await store.insert(newMessage("c", { projectId: P2 }));
      expect([a.message.id, b.message.id, c.message.id]).toEqual(["msg-1", "msg-2", "msg-1"]);
      expect([a.message.seq, b.message.seq, c.message.seq]).toEqual([1, 2, 1]);
    });

    test("the same key returns the same message", async () => {
      const first = await store.insert(newMessage("a"));
      const again = await store.insert(newMessage("a", { text: "other" }));
      expect(first.added).toBe(true);
      expect(again).toEqual({ message: first.message, added: false });
      expect(await store.page(P1, { limit: 10 })).toHaveLength(1);
      expect((await store.insert(newMessage("a", { projectId: P2 }))).added).toBe(true);
    });

    test("concurrent inserts with the same key store one message", async () => {
      const results = await Promise.all([
        store.insert(newMessage("a")),
        store.insert(newMessage("a")),
      ]);
      expect(results[0].message).toEqual(results[1].message);
      expect(results.filter((r) => r.added)).toHaveLength(1);
      expect(await store.page(P1, { limit: 10 })).toHaveLength(1);
    });

    test("references and widgets are kept in order", async () => {
      const chips: Reference[] = [
        { kind: "change", id: "c1", version: 5 },
        { kind: "request", id: "r1", version: 1 },
      ];
      const widgets: Reference[] = [
        { kind: "document", id: "d1", version: 2 },
        { kind: "change", id: "c1", version: 5 },
      ];
      const { message } = await store.insert(
        newMessage("a", {
          author: "orchestrator",
          references: chips,
          widgets,
          thread: { kind: "change", id: C1 },
          replyTo: "msg-1",
        }),
      );
      expect(await store.get(P1, message.id)).toEqual(message);
      expect(message.references).toEqual(chips);
      expect(message.widgets).toEqual(widgets);
      expect(message.thread).toEqual({ kind: "change", id: C1 });
      expect(message.replyTo).toBe("msg-1");
      expect(message.at).toEqual(new Date(1000));
    });

    test("get of an unknown message is undefined", async () => {
      expect(await store.get(P1, "msg-9")).toBeUndefined();
    });

    test("Two pages", async () => {
      for (let i = 1; i <= 30; i++) {
        await store.insert(
          newMessage(`k${i}`, { references: [{ kind: "change", id: `c${i}`, version: 1 }] }),
        );
      }
      const first = await store.page(P1, { limit: 20 });
      expect(first.map((m) => m.seq)).toEqual(Array.from({ length: 20 }, (_, i) => 30 - i));
      expect(first[0]?.references).toEqual([{ kind: "change", id: "c30", version: 1 }]);
      const last = first.at(-1);
      const second = await store.page(P1, { beforeSeq: last?.seq ?? 0, limit: 20 });
      expect(second.map((m) => m.seq)).toEqual(Array.from({ length: 10 }, (_, i) => 10 - i));
      expect(await store.page(P2, { limit: 20 })).toEqual([]);
    });

    test("page from a position towards newer messages", async () => {
      const thread = { kind: "shaping", id: idOf("shaping", "sh-1") } as const;
      const reference = { kind: "change", id: "c1", version: 1 } as const;
      await store.insert(newMessage("a"));
      await store.insert(newMessage("b", { thread }));
      await store.insert(newMessage("c"));
      await store.insert(newMessage("d", { thread, references: [reference] }));
      await store.insert(newMessage("e"));
      const seqs = (page: readonly { seq: number }[]) => page.map((m) => m.seq);
      const from2 = await store.page(P1, { fromSeq: 2, limit: 3 });
      expect(seqs(from2)).toEqual([4, 3, 2]);
      expect(from2[0]?.references).toEqual([reference]);
      expect(seqs(await store.page(P1, { fromSeq: 1, limit: 10 }))).toEqual([5, 4, 3, 2, 1]);
      expect(await store.page(P1, { fromSeq: 6, limit: 3 })).toEqual([]);
      expect(seqs(await store.page(P1, { fromSeq: 1, limit: 1, thread }))).toEqual([2]);
      expect(seqs(await store.page(P1, { fromSeq: 3, limit: 2, thread }))).toEqual([4]);
    });

    test("page of one thread", async () => {
      const thread = { kind: "shaping", id: idOf("shaping", "sh-1") } as const;
      const reference = { kind: "change", id: "c1", version: 1 } as const;
      await store.insert(newMessage("a", { thread }));
      await store.insert(
        newMessage("other-shaping", { thread: { kind: "shaping", id: idOf("shaping", "sh-2") } }),
      );
      await store.insert(newMessage("top"));
      await store.insert(newMessage("b", { thread, references: [reference] }));
      await store.insert(newMessage("p2", { projectId: P2, thread }));
      await store.insert(
        newMessage("same-id", { thread: { kind: "change", id: idOf("change", "sh-1") } }),
      );
      await store.insert(newMessage("c", { thread }));
      const first = await store.page(P1, { thread, limit: 2 });
      expect(first.map((m) => m.seq)).toEqual([6, 4]);
      expect(first[1]?.references).toEqual([reference]);
      const second = await store.page(P1, { thread, beforeSeq: 4, limit: 2 });
      expect(second.map((m) => m.seq)).toEqual([1]);
    });

    test("hand-back mark holds only at its attempt", async () => {
      const { message } = await store.insert(newMessage("a"));
      expect(await store.isHandedBack(P1, message.id, 2)).toBe(false);
      await store.markHandedBack(P1, message.id, 2, new Date(5), "r");
      expect(await store.isHandedBack(P1, message.id, 2)).toBe(true);
      expect(await store.isHandedBack(P1, message.id, 3)).toBe(false);
    });

    test("pending submissions follow the attempt", async () => {
      const a = (await store.insert(newMessage("a"))).message;
      await store.insert(newMessage("t", { thread: { kind: "change", id: C1 } }));
      await store.insert(newMessage("o", { author: "orchestrator" }));
      const b = (await store.insert(newMessage("b", { projectId: P2 }))).message;
      expect((await store.pendingSubmissions(P1)).map((x) => [x.message.id, x.attempt])).toEqual([
        [a.id, 1],
      ]);
      expect((await store.pendingSubmissions(P2)).map((x) => x.message.id)).toEqual([b.id]);
      await store.markSubmitted(P1, a.id, 1);
      expect((await store.pendingSubmissions(P1)).map((x) => x.message.id)).toEqual([]);
      await store.markHandedBack(P1, a.id, 2, new Date(5), "r");
      expect((await store.pendingSubmissions(P1)).map((x) => [x.message.id, x.attempt])).toEqual([
        [a.id, 2],
      ]);
      await store.markSubmitted(P1, a.id, 2);
      await store.markSubmitted(P1, a.id, 1);
      expect(await store.pendingSubmissions(P1)).toEqual([]);
    });

    test("a handed-back thread reply is pending at its attempt, a plain one is not", async () => {
      const t = (await store.insert(newMessage("t", { thread: { kind: "change", id: C1 } })))
        .message;
      const u = (await store.insert(newMessage("u", { thread: { kind: "change", id: C1 } })))
        .message;
      await store.markSubmitted(P1, t.id, 1);
      expect(await store.pendingSubmissions(P1)).toEqual([]);
      await store.markHandedBack(P1, t.id, 2, new Date(5), "not for this change");
      expect(
        (await store.pendingSubmissions(P1)).map((x) => [x.message.id, x.attempt, x.note]),
      ).toEqual([[t.id, 2, "not for this change"]]);
      await store.markSubmitted(P1, t.id, 2);
      expect(await store.pendingSubmissions(P1)).toEqual([]);
      expect(u.id).not.toBe(t.id);
    });

    test("the hand-back reason is kept with the mark", async () => {
      const a = (await store.insert(newMessage("a"))).message;
      await store.markSubmitted(P1, a.id, 1);
      await store.markHandedBack(P1, a.id, 2, new Date(5), "needs a new change");
      expect((await store.pendingSubmissions(P1)).map((x) => x.note)).toEqual([
        "needs a new change",
      ]);
    });

    test("marking handed back reports whether it changed", async () => {
      const a = (await store.insert(newMessage("a"))).message;
      expect(await store.markHandedBack(P1, a.id, 2, new Date(5), "r")).toBe(true);
      expect(await store.markHandedBack(P1, a.id, 2, new Date(6), "again")).toBe(false);
      expect(await store.markHandedBack(P1, a.id, 3, new Date(7), "later")).toBe(true);
      expect(await store.markHandedBack(P1, "msg-9", 2, new Date(8), "r")).toBe(false);
    });

    test("markRouted raises only", async () => {
      const a = (await store.insert(newMessage("a"))).message;
      await store.markSubmitted(P1, a.id, 1);
      await store.markRouted(P1, []);
      await store.markRouted(P1, [{ id: a.id, attempt: 4 }]);
      await store.markRouted(P1, [{ id: a.id, attempt: 2 }]);
      await store.markHandedBack(P1, a.id, 3, new Date(5), "r");
      await store.markSubmitted(P1, a.id, 3);
      // marker 4 is past the hand-back at 3; a marker lowered to 2 would list the row again
      expect((await store.routingCandidates(P1, { limit: 10 })).items).toEqual([]);
    });

    test("markRouted with the same id twice keeps the highest attempt", async () => {
      const a = (await store.insert(newMessage("a"))).message;
      await store.markSubmitted(P1, a.id, 1);
      await store.markRouted(P1, [
        { id: a.id, attempt: 4 },
        { id: a.id, attempt: 2 },
      ]);
      await store.markHandedBack(P1, a.id, 3, new Date(5), "r");
      await store.markSubmitted(P1, a.id, 3);
      expect((await store.routingCandidates(P1, { limit: 10 })).items).toEqual([]);
    });

    test("pending thread replies exclude routed, submitted and handed-back ones", async () => {
      const thread = { kind: "change", id: C1 } as const;
      const plain = (await store.insert(newMessage("plain", { thread }))).message;
      const routed = (await store.insert(newMessage("routed", { thread }))).message;
      const submitted = (await store.insert(newMessage("submitted", { thread }))).message;
      const handed = (await store.insert(newMessage("handed", { thread }))).message;
      await store.insert(newMessage("o", { author: "orchestrator", thread }));
      await store.markRouted(P1, [{ id: routed.id, attempt: 1 }]);
      await store.markSubmitted(P1, submitted.id, 1);
      await store.markHandedBack(P1, handed.id, 2, new Date(5), "r");
      const page = await store.pendingThreadRepliesPage({ limit: 10 });
      expect(page.items.map((m) => m.id)).toEqual([plain.id]);
      expect(page.next).toBeUndefined();
    });

    test("pages across projects neither skip nor repeat", async () => {
      for (const k of ["a", "b", "c"]) await store.insert(newMessage(k));
      for (const k of ["d", "e"]) await store.insert(newMessage(k, { projectId: P2 }));
      const seen: string[] = [];
      let after: { projectId: typeof P1; seq: number } | undefined;
      const sizes: number[] = [];
      for (let i = 0; i < 5; i++) {
        const page = await store.pendingSubmissionsPage({ ...(after ? { after } : {}), limit: 2 });
        sizes.push(page.items.length);
        seen.push(...page.items.map((x) => `${x.message.projectId}/${x.message.seq}`));
        if (page.next === undefined) break;
        after = page.next;
      }
      expect(seen).toEqual([`${P1}/1`, `${P1}/2`, `${P1}/3`, `${P2}/1`, `${P2}/2`]);
      expect(sizes).toEqual([2, 2, 1]);
    });

    test("pending submissions filter attempts in the store", async () => {
      const a = (await store.insert(newMessage("a"))).message;
      await store.insert(newMessage("t", { thread: { kind: "change", id: C1 } }));
      const b = (await store.insert(newMessage("b", { projectId: P2 }))).message;
      const all = await store.pendingSubmissionsPage({ limit: 10 });
      expect(all.items.map((x) => [x.message.id, x.attempt])).toEqual([
        [a.id, 1],
        [b.id, 1],
      ]);
      await store.markSubmitted(P1, a.id, 1);
      await store.markHandedBack(P1, a.id, 2, new Date(5), "r");
      expect((await store.pendingSubmissions(P1)).map((x) => [x.message.id, x.attempt])).toEqual([
        [a.id, 2],
      ]);
      expect((await store.pendingSubmissionsPage({ limit: 10 })).items.map((x) => x.note)).toEqual([
        "r",
        undefined,
      ]);
      await store.markSubmitted(P1, a.id, 2);
      expect(
        (await store.pendingSubmissionsPage({ limit: 10 })).items.map((x) => x.message.id),
      ).toEqual([b.id]);
    });

    test("routing candidates", async () => {
      const a = (await store.insert(newMessage("a"))).message;
      const b = (await store.insert(newMessage("b"))).message;
      const c = (await store.insert(newMessage("c"))).message;
      const never = (await store.insert(newMessage("never"))).message;
      await store.insert(newMessage("x", { projectId: P2 }));
      const ids = async () =>
        (await store.routingCandidates(P1, { limit: 10 })).items.map((i) => [i.id, i.attempt]);
      for (const m of [a, b, c]) await store.markSubmitted(P1, m.id, 1);
      expect(await ids()).toEqual([
        [a.id, 1],
        [b.id, 1],
        [c.id, 1],
      ]);
      await store.markRouted(P1, [{ id: a.id, attempt: 1 }]);
      expect((await ids()).map(([id]) => id)).toEqual([b.id, c.id]);
      // b handed back at 2, submitted at 2, marker 1 → candidate at 2
      await store.markRouted(P1, [{ id: b.id, attempt: 1 }]);
      await store.markHandedBack(P1, b.id, 2, new Date(5), "r");
      expect((await ids()).map(([id]) => id)).toEqual([c.id]);
      await store.markSubmitted(P1, b.id, 2);
      expect(await ids()).toEqual([
        [b.id, 2],
        [c.id, 1],
      ]);
      // marker 2 and handed back at 2 → still a candidate
      await store.markRouted(P1, [{ id: b.id, attempt: 2 }]);
      expect((await ids()).map(([id]) => id)).toContain(b.id);
      // marker lagging behind a redirect: marker 2, handed back at 3, submitted at 3
      await store.markHandedBack(P1, b.id, 3, new Date(6), "r");
      await store.markSubmitted(P1, b.id, 3);
      expect(await ids()).toContainEqual([b.id, 3]);
      // routed at 3 and no hand-back at 3 beyond it → not a candidate once the marker passes it
      await store.markRouted(P1, [{ id: b.id, attempt: 4 }]);
      expect((await ids()).map(([id]) => id)).not.toContain(b.id);
      expect((await ids()).map(([id]) => id)).not.toContain(never.id);
    });

    test("routing candidates page by position", async () => {
      for (const k of ["a", "b", "c"]) {
        const m = (await store.insert(newMessage(k))).message;
        await store.markSubmitted(P1, m.id, 1);
      }
      const first = await store.routingCandidates(P1, { limit: 2 });
      expect(first.items.map((i) => i.id)).toEqual(["msg-1", "msg-2"]);
      const second = await store.routingCandidates(P1, { limit: 2, after: first.next! });
      expect(second.items.map((i) => i.id)).toEqual(["msg-3"]);
      expect(second.next).toBeUndefined();
    });

    test("handed back among", async () => {
      const a = (await store.insert(newMessage("a"))).message;
      const b = (await store.insert(newMessage("b"))).message;
      const c = (await store.insert(newMessage("c"))).message;
      await store.markHandedBack(P1, b.id, 2, new Date(5), "r");
      const items = [
        { id: a.id, attempt: 2 },
        { id: b.id, attempt: 2 },
        { id: c.id, attempt: 1 },
      ];
      expect(await store.handedBackAmong(P1, items)).toEqual(new Set([b.id]));
      expect(await store.handedBackAmong(P1, [{ id: b.id, attempt: 3 }])).toEqual(new Set());
      expect(await store.handedBackAmong(P1, [])).toEqual(new Set());
    });

    test("a question is read back through every read", async () => {
      const asked = (await store.insert(newMessage("a"))).message;
      expect(asked.clarifiedAttempt).toBeUndefined();
      const { message, added } = await ask(store, asked.id);
      expect(added).toBe(true);
      expect(message).toMatchObject({ id: "msg-2", author: "orchestrator" });
      expect(message.question).toEqual({ messageId: asked.id, attempt: 2, choices: CHOICES });
      expect(await store.get(P1, message.id)).toEqual(message);
      expect(await store.questionAbout(P1, asked.id, 2)).toEqual(message);
      const waiting = { ...asked, clarifiedAttempt: 2 };
      expect(await store.page(P1, { limit: 10 })).toEqual([message, waiting]);
      expect(await store.many(P1, [message.id, "msg-9", asked.id])).toEqual([waiting, message]);
      expect(await store.many(P1, [])).toEqual([]);
      expect(await store.many(P2, [message.id])).toEqual([]);
      expect(await store.questionAbout(P1, asked.id, 3)).toBeUndefined();
      expect(await store.questionAbout(P2, asked.id, 2)).toBeUndefined();
      expect((await store.pendingSubmissions(P1)).map((x) => x.message)).toEqual([waiting]);
    });

    test("a second question with the same key returns the first", async () => {
      const asked = (await store.insert(newMessage("a"))).message;
      const first = await ask(store, asked.id);
      expect(await store.claimQuestion(P1, asked.id, 2, ATTACH, "user")).toBe(true);
      const again = await ask(store, asked.id);
      expect(again.added).toBe(false);
      expect(again.message.id).toBe(first.message.id);
      expect(again.message.question?.settled?.target).toEqual(ATTACH);
      expect(await store.page(P1, { limit: 10 })).toHaveLength(2);
    });

    test("a question is claimed once, and a release opens it again", async () => {
      const asked = (await store.insert(newMessage("a"))).message;
      await ask(store, asked.id);
      const settled = async () => (await store.questionAbout(P1, asked.id, 2))?.question?.settled;
      expect(await store.claimQuestion(P1, asked.id, 3, ATTACH, "user")).toBe(false);
      expect(await store.claimQuestion(P1, asked.id, 2, ATTACH, "user")).toBe(true);
      expect(await store.claimQuestion(P1, asked.id, 2, { decision: "reply" }, "user")).toBe(false);
      expect(await settled()).toEqual({ target: ATTACH, by: "user", done: false });
      await store.releaseQuestion(P1, asked.id, 2);
      expect(await settled()).toBeUndefined();
      const reply: RedirectTarget = { decision: "reply" };
      expect(await store.claimQuestion(P1, asked.id, 2, reply, "orchestrator")).toBe(true);
      await store.finishQuestions(P1, [{ messageId: asked.id, attempt: 2 }]);
      await store.releaseQuestion(P1, asked.id, 2);
      expect(await settled()).toEqual({ target: reply, by: "orchestrator", done: true });
      expect(await store.claimQuestion(P1, asked.id, 2, ATTACH, "user")).toBe(false);
    });

    test("unsettled questions are newest first and skip finished ones", async () => {
      const ids: string[] = [];
      for (const key of ["a", "b", "c"]) ids.push((await store.insert(newMessage(key))).message.id);
      const [a = "", b = "", c = ""] = ids;
      for (const id of [a, b, c]) await ask(store, id);
      const other = (await store.insert(newMessage("d", { projectId: P2 }))).message;
      await ask(store, other.id, 2, P2);
      await store.claimQuestion(P1, a, 2, ATTACH, "user");
      await store.finishQuestions(P1, []);
      await store.finishQuestions(P1, [{ messageId: b, attempt: 2 }]);
      const about = async (p: typeof P1) =>
        (await store.unsettledQuestions(p)).map((m) => [m.projectId, m.question?.messageId]);
      expect(await about(P1)).toEqual([
        [P1, c],
        [P1, a],
      ]);
      expect(await about(P2)).toEqual([[P2, other.id]]);
    });

    test("a superseded question is left out of the unsettled ones", async () => {
      const ids: string[] = [];
      for (const key of ["a", "b", "c", "d"]) {
        ids.push((await store.insert(newMessage(key))).message.id);
      }
      const [unmarked = "", lagging = "", current = "", superseded = ""] = ids;
      for (const id of ids) await ask(store, id);
      await store.markRouted(P1, [
        { id: lagging, attempt: 1 },
        { id: current, attempt: 2 },
        { id: superseded, attempt: 3 },
      ]);
      const about = async (p: typeof P1) =>
        (await store.unsettledQuestions(p)).map((m) => m.question?.messageId);
      expect(await about(P1)).toEqual([current, lagging, unmarked]);
    });

    test("claimed questions are the claimed ones that are not done", async () => {
      const ids: string[] = [];
      for (const key of ["a", "b", "c"]) ids.push((await store.insert(newMessage(key))).message.id);
      const [open = "", claimed = "", done = ""] = ids;
      for (const id of ids) await ask(store, id);
      const other = (await store.insert(newMessage("d", { projectId: P2 }))).message;
      const asking = await ask(store, other.id, 2, P2);
      for (const id of [claimed, done]) await store.claimQuestion(P1, id, 2, ATTACH, "user");
      await store.claimQuestion(P2, other.id, 2, ATTACH, "orchestrator");
      await store.finishQuestions(P1, [{ messageId: done, attempt: 2 }]);
      const claims = await store.claimedQuestions();
      expect(claims.map((c) => [c.projectId, c.messageId])).toEqual([
        [P1, claimed],
        [P2, other.id],
      ]);
      expect(claims[1]?.questionId).toBe(asking.message.id);
      await store.releaseQuestion(P1, claimed, 2);
      expect(await store.claimedQuestions()).toHaveLength(1);
      expect(open).toBe("msg-1");
    });

    test("a question is withdrawn while its message is handed back at its attempt", async () => {
      const asked = (await store.insert(newMessage("a"))).message;
      await store.markHandedBack(P1, asked.id, 2, new Date(5), "not here");
      const { message } = await ask(store, asked.id, 3);
      expect(message.question?.withdrawn).toBeUndefined();
      expect((await store.get(P1, asked.id))?.clarifiedAttempt).toBe(3);
      await store.markHandedBack(P1, asked.id, 3, new Date(6), "answer");
      expect((await store.get(P1, message.id))?.question?.withdrawn).toBe(true);
      expect((await store.get(P1, asked.id))?.clarifiedAttempt).toBeUndefined();
      await store.markHandedBack(P1, asked.id, 4, new Date(7), "later");
      expect((await store.get(P1, message.id))?.question?.withdrawn).toBeUndefined();
      expect((await store.get(P1, asked.id))?.clarifiedAttempt).toBe(3);
    });

    test("the hand-back reason is that of the given attempt", async () => {
      const asked = (await store.insert(newMessage("a"))).message;
      expect(await store.handedBackReason(P1, asked.id, 2)).toBeUndefined();
      await store.markHandedBack(P1, asked.id, 2, new Date(5), "not here");
      expect(await store.handedBackReason(P1, asked.id, 2)).toBe("not here");
      expect(await store.handedBackReason(P1, asked.id, 3)).toBeUndefined();
      expect(await store.handedBackReason(P1, "msg-9", 2)).toBeUndefined();
    });

    test("the conversation mapping is unique per project and counts wakes", async () => {
      expect(await store.conversationOf(P1)).toBeUndefined();
      expect(await store.recordWake(P1)).toBe(0);
      expect(await store.saveConversation(P1, "conv-1")).toBe("conv-1");
      expect(await store.saveConversation(P1, "conv-2")).toBe("conv-1");
      expect(await store.saveConversation(P2, "conv-3")).toBe("conv-3");
      expect(await store.recordWake(P1)).toBe(1);
      expect(await store.recordWake(P1)).toBe(2);
      expect(await store.conversationOf(P1)).toEqual({ conversationId: "conv-1", wakes: 2 });
      expect(await store.conversationOf(P2)).toEqual({ conversationId: "conv-3", wakes: 0 });
    });

    test("undelivered events are kept once, oldest first, until forgotten", async () => {
      await store.rememberUndelivered(P1, "e1", "r1");
      await store.rememberUndelivered(P2, "e2", "r2");
      await store.rememberUndelivered(P1, "e1", "other");
      await store.rememberUndelivered(P1, "e3", "r3");
      expect((await store.undelivered()).map((u) => [u.projectId, u.eventId, u.route])).toEqual([
        [P1, "e1", "r1"],
        [P2, "e2", "r2"],
        [P1, "e3", "r3"],
      ]);
      expect((await store.undelivered(P2)).map((u) => u.eventId)).toEqual(["e2"]);
      await store.forgetUndelivered(P1, "e1");
      await store.forgetUndelivered(P1, "e1");
      expect((await store.undelivered()).map((u) => u.eventId)).toEqual(["e2", "e3"]);
    });

    test("a failed redelivery is counted per undelivered event", async () => {
      await store.rememberUndelivered(P1, "e1", "r1");
      expect(await store.recordRedeliveryFailure(P1, "e1")).toBe(1);
      expect(await store.recordRedeliveryFailure(P1, "e1")).toBe(2);
      await store.rememberUndelivered(P1, "e1", "again");
      expect(await store.recordRedeliveryFailure(P1, "e1")).toBe(3);
      expect(await store.recordRedeliveryFailure(P1, "gone")).toBe(0);
    });

    test("own requests are remembered once", async () => {
      expect(await store.isOwnRequest("rq1")).toBe(false);
      await store.rememberOwnRequest("rq1");
      await store.rememberOwnRequest("rq1");
      expect(await store.isOwnRequest("rq1")).toBe(true);
      expect(await store.isOwnRequest("rq2")).toBe(false);
    });

    test("a scope decision is pending from its mark until it is resolved", async () => {
      const C2 = idOf("change", "c2");
      await store.markScopeDecisionPending(P1, C1, "scope:p1:msg-1");
      await store.markScopeDecisionPending(P1, C1, "scope:p1:msg-1");
      await store.markScopeDecisionPending(P1, C1, "scope:p1:msg-2");
      expect(await store.hasPendingScopeDecision(P1, C1)).toBe(true);
      expect(await store.hasPendingScopeDecision(P1, C2)).toBe(false);
      expect(await store.hasPendingScopeDecision(P2, C1)).toBe(false);

      await store.resolveScopeDecision(P1, "scope:p1:msg-1", "rq1");
      expect(await store.isOwnRequest("rq1")).toBe(true);
      expect(await store.hasPendingScopeDecision(P1, C1)).toBe(true);
      await store.resolveScopeDecision(P1, "scope:p1:msg-2", undefined);
      expect(await store.hasPendingScopeDecision(P1, C1)).toBe(false);
      await store.resolveScopeDecision(P1, "scope:p1:msg-1", "rq1");
      expect(await store.isOwnRequest("rq1")).toBe(true);
    });

    test("clearing pending scope decisions drops every unresolved mark and keeps own requests", async () => {
      await store.markScopeDecisionPending(P1, C1, "scope:p1:msg-1");
      await store.markScopeDecisionPending(P2, C1, "scope:p2:msg-1");
      await store.resolveScopeDecision(P1, "scope:p1:msg-0", "rq0");
      await store.clearPendingScopeDecisions();
      expect(await store.hasPendingScopeDecision(P1, C1)).toBe(false);
      expect(await store.hasPendingScopeDecision(P2, C1)).toBe(false);
      expect(await store.isOwnRequest("rq0")).toBe(true);
    });
  });
}
