import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { sql } from "kysely";
import type { RedirectTarget } from "../../src/domain/clarification.ts";
import { CLOSED_DAYS, RECENT_READ } from "../../src/server/context-facts.ts";
import { seedRouted, storeUser } from "../testing/seed-history.ts";
import { P1, P2, setupOrchestrator, type OrchestratorTestbed } from "../testing/testbed.ts";

let current: OrchestratorTestbed | undefined;
const setup = async () => (current = await setupOrchestrator());
afterEach(() => current?.dispose());

const must = <T>(r: { ok: true; value: T } | { ok: false; error: { code: string } }): T => {
  if (!r.ok) throw new Error(`unexpected ${r.error.code}`);
  return r.value;
};

const LIMITS: RedirectTarget = { decision: "shape", title: "Login limits" };
const CHOICES: readonly RedirectTarget[] = [{ decision: "reply" }, LIMITS];

const post = async (s: OrchestratorTestbed, key: string) =>
  must(await s.service.postUserMessage({ projectId: P1, text: `text ${key}`, key }));

const ask = async (s: OrchestratorTestbed, messageId: string) =>
  must(
    await s.service.askClarification(P1, { messageId, question: "Where to?", choices: CHOICES }),
  );

const route = async (s: OrchestratorTestbed, messageId: string) =>
  must(
    await s.routing.record({
      projectId: P1,
      messageId,
      routing: { decision: "reply" },
      reason: "seed",
      evidence: ["x"],
    }),
  );

const lineIds = async (s: OrchestratorTestbed) =>
  (await s.service.conversationFacts(P1)).lines.map((line) => line.message.id);

const openIds = async (s: OrchestratorTestbed) =>
  (await s.service.conversationFacts(P1)).questions.map((q) => q.question.id);

const rowsChanged = async (s: OrchestratorTestbed) =>
  (await sql<{ n: number }>`select total_changes() as n`.execute(s.db)).rows[0]?.n;

describe("status snapshot", () => {
  const daysAgo = (s: OrchestratorTestbed, days: number) =>
    new Date(s.clock.now().getTime() - days * 86_400_000);

  test("Recently merged change", async () => {
    const s = await setup();
    const closed = (id: string, days: number) => ({
      id: idOf("change", id),
      name: `name-${id}`,
      outcome: "merged" as const,
      closedAt: daysAgo(s, days),
    });
    s.changes.setClosed(P1, [closed("c1", 3), closed("c3", CLOSED_DAYS), closed("c2", 30)]);
    const snapshot = await s.service.statusSnapshot(P1);
    expect(snapshot?.closed).toStrictEqual([closed("c1", 3), closed("c3", CLOSED_DAYS)]);
  });

  test("lists the open requests, changes and Shapings with status, issues and age", async () => {
    const s = await setup();
    const at = (days: number) => daysAgo(s, days);
    s.changes.setOpen(P1, [{ id: "c1", title: "per-ip-cap", status: "running", openedAt: at(3) }]);
    s.shapings.setOpen(P1, [
      { id: "sh1", title: "Rate limits", status: "investigating", issues: [12], openedAt: at(2) },
    ]);
    s.requests.setWaiting(P1, [
      { id: "rq1", kind: "question", title: "Which limit?", openedAt: at(1) },
    ]);
    expect(await s.service.statusSnapshot(P1)).toStrictEqual({
      project: "acme/shop",
      open: [
        { kind: "request", id: "rq1", title: "Which limit?", status: "question", openedAt: at(1) },
        { kind: "change", id: "c1", title: "per-ip-cap", status: "running", openedAt: at(3) },
        {
          kind: "shaping",
          id: "sh1",
          title: "Rate limits",
          status: "investigating",
          issues: [12],
          openedAt: at(2),
        },
      ],
      closed: [],
    });
  });

  test("an unknown project has no snapshot", async () => {
    const s = await setup();
    expect(await s.service.statusSnapshot(idOf("project", "gone"))).toBeUndefined();
  });
});

describe("conversation facts", () => {
  test("an unrouted user message is an input and left out", async () => {
    const s = await setup();
    const routed = await post(s, "a");
    await route(s, routed.id);
    await post(s, "b");
    await storeUser(s, P1, "c", { kind: "change", id: idOf("change", "c1") });
    expect(await lineIds(s)).toEqual([routed.id]);
  });

  test("a handed-back user message is left out until it is routed again", async () => {
    const s = await setup();
    const m = await post(s, "a");
    await route(s, m.id);
    await s.chat.markHandedBack(P1, m.id, 2, s.clock.now(), "not ours");
    expect(await lineIds(s)).toEqual([]);
    must(await s.routing.redirect(P1, m.id, { decision: "reply" }));
    expect(await lineIds(s)).toEqual([m.id]);
  });

  test("Thread message is marked", async () => {
    const s = await setup();
    const c1 = idOf("change", "c1");
    const reply = await storeUser(s, P1, "t", { kind: "change", id: c1 });
    await route(s, reply.id);
    const { lines } = await s.service.conversationFacts(P1);
    expect(lines[0]?.message.thread).toEqual({ kind: "change", id: c1 });
  });

  test("a user line carries its current routing, another line none", async () => {
    const s = await setup();
    const m = await post(s, "a");
    await route(s, m.id);
    must(await s.routing.redirect(P1, m.id, { decision: "shape", shapingId: "sh1" }));
    const said = must(
      await s.service.postOrchestratorMessage({ projectId: P1, text: "done", key: "o1" }),
    );
    const { lines } = await s.service.conversationFacts(P1);
    expect(lines).toStrictEqual([
      { message: said },
      {
        message: expect.objectContaining({ id: m.id }),
        routing: expect.objectContaining({ decision: "shape" }),
      },
    ]);
  });

  test("the lines come from the newest messages only, newest first", async () => {
    const s = await setup();
    const messages = await seedRouted(s, P1, RECENT_READ + 2, { submitted: true });
    expect(await lineIds(s)).toEqual(
      messages
        .slice(2)
        .map((m) => m.id)
        .toReversed(),
    );
  });

  test("an open question comes with the message it asks about, newest first", async () => {
    const s = await setup();
    const first = await post(s, "a");
    const second = await post(s, "b");
    const askedFirst = await ask(s, first.id);
    const askedSecond = await ask(s, second.id);
    const facts = await s.service.conversationFacts(P1);
    expect(facts.questions.map((q) => [q.question.id, q.asked.id, q.asked.text])).toEqual([
      [askedSecond.id, second.id, "text b"],
      [askedFirst.id, first.id, "text a"],
    ]);
    expect(facts.lines.map((l) => l.message.id)).toEqual([
      askedSecond.id,
      askedFirst.id,
      second.id,
      first.id,
    ]);
    expect((await s.service.conversationFacts(P2)).questions).toEqual([]);
  });

  test("an open question about a message older than the newest is still returned", async () => {
    const s = await setup();
    const old = await post(s, "a");
    const question = await ask(s, old.id);
    await seedRouted(s, P1, RECENT_READ, { submitted: true });
    const { questions } = await s.service.conversationFacts(P1);
    expect(questions.map((q) => [q.question.id, q.asked.id])).toEqual([[question.id, old.id]]);
  });

  test("a settled question is not returned", async () => {
    const s = await setup();
    const m = await post(s, "a");
    const question = await ask(s, m.id);
    must(await s.service.answerQuestion(P1, question.id, 1));
    expect(await openIds(s)).toEqual([]);
  });

  test("a question whose message is handed back is not returned", async () => {
    const s = await setup();
    const m = await post(s, "a");
    await ask(s, m.id);
    await s.chat.markHandedBack(P1, m.id, 2, s.clock.now(), "not ours");
    expect(await openIds(s)).toEqual([]);
  });

  test("the read writes nothing, also between a question and its reply routing", async () => {
    const s = await setup();
    const m = await post(s, "a");
    const { message: question } = await s.chat.insertQuestion(
      {
        projectId: P1,
        author: "orchestrator",
        text: "Where to?",
        references: [],
        widgets: [],
        key: "q1",
        at: s.clock.now(),
      },
      { messageId: m.id, attempt: 2, choices: CHOICES },
    );
    const before = await rowsChanged(s);
    expect(await openIds(s)).toEqual([]);
    expect(await lineIds(s)).toEqual([question.id]);
    expect(await rowsChanged(s)).toBe(before);
    await route(s, m.id);
    expect(await openIds(s)).toEqual([question.id]);
    must(await s.routing.redirect(P1, m.id, { decision: "reply" }));
    const routedOn = await rowsChanged(s);
    expect(await openIds(s)).toEqual([]);
    expect(await rowsChanged(s)).toBe(routedOn);
    expect((await s.chat.unsettledQuestions(P1)).map((q) => q.id)).toEqual([question.id]);
  });

  test("superseded questions add no asked message to the read", async () => {
    const s = await setup();
    for (let n = 0; n < 50; n++) {
      const m = await post(s, `old-${n}`);
      await ask(s, m.id);
      must(await s.routing.redirect(P1, m.id, { decision: "reply" }));
      await s.chat.markRouted(P1, [{ id: m.id, attempt: 3 }]);
    }
    const open = await post(s, "open");
    await ask(s, open.id);
    const many = spyOn(s.chat, "many");
    await s.service.conversationFacts(P1);
    expect(many.mock.calls).toEqual([[P1, [open.id]]]);
  });

  test("the queries do not grow with the messages or the questions", async () => {
    const s = await setup();
    const measure = async () => {
      s.storeQueries.reset();
      const facts = await s.service.conversationFacts(P1);
      return { queries: s.storeQueries.count, questions: facts.questions.length };
    };
    const first = await post(s, "a");
    await ask(s, first.id);
    const few = await measure();
    await seedRouted(s, P1, 1000, { submitted: true });
    for (const key of ["b", "c", "d"]) await ask(s, (await post(s, key)).id);
    const many = await measure();
    expect(few.questions).toBe(1);
    expect(many.questions).toBe(4);
    expect(many.queries).toBe(few.queries);
  });
});
