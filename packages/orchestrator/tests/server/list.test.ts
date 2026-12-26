import { afterEach, describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { encodeCursor } from "../../src/domain/cursor.ts";
import type { ChatPage } from "../../src/ports.ts";
import { P1, setupOrchestrator, type OrchestratorTestbed } from "../testing/testbed.ts";

let current: OrchestratorTestbed | undefined;
const setup = async () => (current = await setupOrchestrator());
afterEach(() => current?.dispose());

const must = <T>(r: { ok: true; value: T } | { ok: false; error: { code: string } }): T => {
  if (!r.ok) throw new Error(`unexpected ${r.error.code}`);
  return r.value;
};
const code = (r: { ok: boolean; error?: { code: string } }) => (r.ok ? "ok" : r.error?.code);

async function fill(s: OrchestratorTestbed, n: number, from = 1) {
  for (let i = from; i <= n; i++) {
    must(await s.service.postUserMessage({ projectId: P1, text: `m${i}`, key: `k${i}` }));
  }
}

const seqs = (page: ChatPage) => page.entries.map((e) => e.message.seq);
const range = (from: number, to: number) =>
  Array.from({ length: from - to + 1 }, (_, i) => from - i);
const at = (cursor: string | undefined): string => {
  if (cursor === undefined) throw new Error("expected a cursor");
  return cursor;
};

const CHOICES = [
  { decision: "reply" },
  { decision: "shape", title: "Login limits" },
  { decision: "shape", title: "Session limits" },
] as const;

/** A posted user message with a question about it; returns both ids. */
async function askedMessage(s: OrchestratorTestbed, key: string) {
  const { id } = must(await s.service.postUserMessage({ projectId: P1, text: key, key }));
  const question = must(
    await s.service.askClarification(P1, {
      messageId: id,
      question: "Where should this go?",
      choices: CHOICES,
    }),
  );
  return { id, question: question.id };
}

describe("chat list", () => {
  test("Question in the list", async () => {
    const s = await setup();
    const { id, question } = await askedMessage(s, "k1");
    const listed = async () => {
      const { entries } = must(await s.service.listMessages(P1, {}));
      return {
        asked: entries.find((e) => e.message.id === id),
        question: entries.find((e) => e.message.id === question),
      };
    };
    const open = await listed();
    expect(open.question?.question).toEqual({ messageId: id, choices: CHOICES, open: true });
    expect(open.asked?.waiting).toBe(true);
    must(await s.service.answerQuestion(P1, question, 1));
    const settled = await listed();
    expect(settled.question?.question).toEqual({
      messageId: id,
      choices: CHOICES,
      open: false,
      chosen: 1,
    });
    expect(settled.asked).not.toHaveProperty("waiting");
  });

  test("A question and its message are read across pages", async () => {
    const s = await setup();
    await askedMessage(s, "k1");
    const first = must(await s.service.listMessages(P1, { limit: 1 }));
    expect(first.entries[0]?.question?.open).toBe(true);
    const second = must(
      await s.service.listMessages(P1, {
        limit: 1,
        ...(first.next === undefined ? {} : { cursor: first.next }),
      }),
    );
    expect(second.entries[0]?.waiting).toBe(true);
  });

  test("Two pages", async () => {
    const s = await setup();
    await fill(s, 30);
    const first = must(await s.service.listMessages(P1, { limit: 20 }));
    expect(first.entries.map((e) => e.message.seq)).toEqual(
      Array.from({ length: 20 }, (_, i) => 30 - i),
    );
    expect(first.next).toBeDefined();
    const second = must(
      await s.service.listMessages(P1, {
        limit: 20,
        ...(first.next === undefined ? {} : { cursor: first.next }),
      }),
    );
    expect(second.entries.map((e) => e.message.seq)).toEqual(
      Array.from({ length: 10 }, (_, i) => 10 - i),
    );
    expect(second.next).toBeUndefined();
  });

  test("Pages on both sides of a cursor meet", async () => {
    const s = await setup();
    await fill(s, 70);
    const cursor = at(must(await s.service.listMessages(P1, { limit: 30 })).next);
    expect(seqs(must(await s.service.listMessages(P1, { limit: 30, cursor })))).toEqual(
      range(40, 11),
    );
    const newer = must(await s.service.listMessages(P1, { limit: 30, cursor, direction: "newer" }));
    expect(seqs(newer)).toEqual(range(70, 41));
    expect(newer.previous).toBeUndefined();
  });

  test("Newer pages reach the newest message", async () => {
    const s = await setup();
    await fill(s, 70);
    const first = must(await s.service.listMessages(P1, { limit: 30, direction: "newer" }));
    expect(seqs(first)).toEqual(range(30, 1));
    expect(first.next).toBeUndefined();
    const second = must(
      await s.service.listMessages(P1, {
        limit: 30,
        direction: "newer",
        cursor: at(first.previous),
      }),
    );
    expect(seqs(second)).toEqual(range(60, 31));
    const third = must(
      await s.service.listMessages(P1, {
        limit: 30,
        direction: "newer",
        cursor: at(second.previous),
      }),
    );
    expect(seqs(third)).toEqual(range(70, 61));
    expect(third.previous).toBeUndefined();
  });

  test("Newer page fills up", async () => {
    const s = await setup();
    await fill(s, 20);
    const cursor = encodeCursor(11);
    const list = () =>
      s.service.listMessages(P1, { limit: 30, direction: "newer", cursor }).then(must);
    expect(seqs(await list())).toEqual(range(20, 11));
    await fill(s, 25, 21);
    expect(seqs(await list())).toEqual(range(25, 11));
  });

  test("Newer messages of one thread", async () => {
    const s = await setup();
    const thread = { kind: "shaping", id: idOf("shaping", "sh-1") } as const;
    for (const [i, t] of [
      undefined,
      thread,
      undefined,
      thread,
      undefined,
      thread,
      undefined,
    ].entries()) {
      await s.chat.insert({
        projectId: P1,
        author: "user",
        text: `m${i + 1}`,
        references: [],
        widgets: [],
        ...(t === undefined ? {} : { thread: t }),
        key: `k${i + 1}`,
        at: new Date(1000),
      });
    }
    const first = must(await s.service.listMessages(P1, { thread, limit: 2, direction: "newer" }));
    expect(seqs(first)).toEqual([4, 2]);
    const second = must(
      await s.service.listMessages(P1, {
        thread,
        limit: 2,
        direction: "newer",
        cursor: at(first.previous),
      }),
    );
    expect(seqs(second)).toEqual([6]);
    expect(second.previous).toBeUndefined();
  });

  test("The end where a read started repeats its cursor", async () => {
    const s = await setup();
    await fill(s, 70);
    const cursor = encodeCursor(41);
    expect(must(await s.service.listMessages(P1, { limit: 30, cursor })).previous).toBe(cursor);
    expect(
      must(await s.service.listMessages(P1, { limit: 30, cursor, direction: "newer" })).next,
    ).toBe(cursor);
    expect(
      must(await s.service.listMessages(P1, { limit: 30, direction: "newer" })).next,
    ).toBeUndefined();
    expect(must(await s.service.listMessages(P1, { limit: 30 })).previous).toBeUndefined();
  });

  test("A newer page that ends exactly at the newest message has no previous cursor", async () => {
    const s = await setup();
    await fill(s, 60);
    const second = must(
      await s.service.listMessages(P1, {
        limit: 30,
        direction: "newer",
        cursor: encodeCursor(31),
      }),
    );
    expect(seqs(second)).toEqual(range(60, 31));
    expect(second.previous).toBeUndefined();
  });

  test("A page that ends exactly at the oldest message has no cursor", async () => {
    const s = await setup();
    await fill(s, 3);
    expect(must(await s.service.listMessages(P1, { limit: 3 })).next).toBeUndefined();
    expect(must(await s.service.listMessages(P1, {})).entries).toHaveLength(3);
  });

  test("Routing in the list equals the routing log", async () => {
    const s = await setup();
    await fill(s, 2);
    must(await s.service.routeFallback(P1, "msg-1", "r1"));
    must(await s.routing.redirect(P1, "msg-1", { decision: "shape" }));
    must(await s.service.postOrchestratorMessage({ projectId: P1, text: "o", key: "o1" }));
    const page = must(await s.service.listMessages(P1, {}));
    const byId = new Map(page.entries.map((e) => [e.message.id, e]));
    expect(byId.get("msg-1")?.routing).toEqual(must(await s.routing.get(P1, "msg-1")));
    expect(byId.get("msg-2")?.routing).toBeUndefined();
    expect(byId.get("msg-3")?.routing).toBeUndefined();
    expect(byId.get("msg-3")?.message.author).toBe("orchestrator");
  });

  test("Bad cursor and limit", async () => {
    const s = await setup();
    expect(code(await s.service.listMessages(P1, { cursor: "%%%" }))).toBe("invalid-cursor");
    expect(code(await s.service.listMessages(P1, { limit: 0 }))).toBe("invalid-page");
  });

  test("Messages of one thread", async () => {
    const s = await setup();
    const thread = { kind: "shaping", id: idOf("shaping", "sh-1") } as const;
    const other = { kind: "shaping", id: idOf("shaping", "sh-2") } as const;
    const threads = [thread, other, undefined, thread, other, undefined, thread];
    for (const [i, t] of [...threads, undefined, undefined].entries()) {
      await s.chat.insert({
        projectId: P1,
        author: "user",
        text: `m${i + 1}`,
        references: [],
        widgets: [],
        ...(t === undefined ? {} : { thread: t }),
        key: `k${i + 1}`,
        at: new Date(1000),
      });
    }
    const first = must(await s.service.listMessages(P1, { thread, limit: 2 }));
    expect(first.entries.map((e) => e.message.text)).toEqual(["m7", "m4"]);
    const second = must(
      await s.service.listMessages(P1, {
        thread,
        limit: 2,
        ...(first.next === undefined ? {} : { cursor: first.next }),
      }),
    );
    expect(second.entries.map((e) => e.message.text)).toEqual(["m1"]);
    expect(second.next).toBeUndefined();
  });

  test("Fixed number of queries", async () => {
    const s = await setup();
    await fill(s, 20);
    for (let i = 1; i <= 20; i++) {
      must(await s.service.routeFallback(P1, `msg-${i}`, "r"));
    }
    must(
      await s.service.postOrchestratorMessage({
        projectId: P1,
        text: "w",
        widgets: ["ref:change/c1@1"],
        key: "o1",
      }),
    );
    const thread = { kind: "shaping", id: idOf("shaping", "sh-1") } as const;
    for (const key of ["t1", "t2"]) {
      const { message } = await s.chat.insert({
        projectId: P1,
        author: "user",
        text: key,
        references: [],
        widgets: [{ kind: "change", id: "c1", version: 1 }],
        thread,
        key,
        at: new Date(1000),
      });
      must(await s.service.routeFallback(P1, message.id, "r"));
    }
    for (const direction of ["older", "newer"] as const) {
      for (const limit of [1, 20]) {
        s.storeQueries.reset();
        must(await s.service.listMessages(P1, { limit, direction }));
        expect(s.storeQueries.count).toBeLessThanOrEqual(4);
        s.storeQueries.reset();
        const { entries } = must(await s.service.listMessages(P1, { limit, thread, direction }));
        expect(s.storeQueries.count).toBeLessThanOrEqual(4);
        expect(entries).toHaveLength(Math.min(limit, 2));
        expect(
          entries.every((e) => e.routing !== undefined && e.message.widgets.length === 1),
        ).toBe(true);
      }
    }
    for (let i = 1; i <= 5; i++) await askedMessage(s, `q${i}`);
    for (const direction of ["older", "newer"] as const) {
      s.storeQueries.reset();
      const page = must(await s.service.listMessages(P1, { limit: 100, direction }));
      expect(s.storeQueries.count).toBeLessThanOrEqual(4);
      expect(page.entries.filter((e) => e.question?.open === true)).toHaveLength(5);
      expect(page.entries.filter((e) => e.waiting === true)).toHaveLength(5);
    }
    expect(s.tracer.spans.some((x) => x.name === "orchestrator.list-messages")).toBe(true);
  });
});
