import { afterEach, describe, expect, test } from "bun:test";
import { domainError, err, idOf } from "@livespec/contracts";
import { formatChip } from "@livespec/references";
import type { RedirectTarget } from "../../src/domain/clarification.ts";
import { ANSWER_REDIRECT_REASON } from "../../src/domain/texts.ts";
import type { AskInput } from "../../src/server/ask-question.ts";
import type { OrchestratorDeps } from "../../src/server/deps.ts";
import { createOrchestratorService } from "../../src/server/orchestrator-service.ts";
import { routeMessage } from "../../src/server/tools/route-message.ts";
import { P1, P2, setupOrchestrator, type OrchestratorTestbed } from "../testing/testbed.ts";

let current: OrchestratorTestbed | undefined;
/** `c1` and `c2` are started with main sessions `s1` and `s2`; posted events are collected. */
async function setup() {
  const s = await setupOrchestrator();
  current = s;
  s.changes.add({ id: "c1", projectId: P1, stage: "started", mainSession: "s1" });
  s.changes.add({ id: "c2", projectId: P1, stage: "started", mainSession: "s2" });
  const posted: string[] = [];
  s.bus.subscribe("chat.message-posted", (e) => void posted.push(e.payload.messageId));
  return { ...s, posted };
}
type Bed = Awaited<ReturnType<typeof setup>>;
afterEach(() => current?.dispose());

const must = <T>(r: { ok: true; value: T } | { ok: false; error: { code: string } }): T => {
  if (!r.ok) throw new Error(`unexpected ${r.error.code}`);
  return r.value;
};
const code = (r: { ok: boolean; error?: { code: string } }) => (r.ok ? "ok" : r.error?.code);

const C1: RedirectTarget = { decision: "attach", changeId: idOf("change", "c1") };
const LIMITS: RedirectTarget = { decision: "shape", title: "Login limits" };
const REPLY: RedirectTarget = { decision: "reply" };
const [ATTACH, SHAPE, ANSWER] = [0, 1, 2];
const CHOICES = [C1, LIMITS, REPLY];

const post = async (s: Bed, text = "limit the logins", key = "k1") =>
  must(await s.service.postUserMessage({ projectId: P1, text, key })).id;
const askInput = (messageId: string, over: Partial<AskInput> = {}): AskInput => ({
  messageId,
  question: "Where should this go?",
  choices: CHOICES,
  ...over,
});
const ask = async (s: Bed, messageId: string, over: Partial<AskInput> = {}) =>
  must(await s.service.askClarification(P1, askInput(messageId, over))).id;
/** `msg-1` with an open question about it. */
async function asked(s: Bed) {
  const id = await post(s);
  return { id, question: await ask(s, id) };
}
const record = async (s: Bed, id: string) => must(await s.routing.get(P1, id));
const settled = async (s: Bed, question: string) =>
  (await s.chat.get(P1, question))?.question?.settled;
const inputs = async (s: Bed, session = "s1") =>
  (await s.queue.list({ sessionId: idOf("session", session) })).map((i) => i.text);
const submissions = (s: Bed, id: string) =>
  s.conversation.submissions.filter((x) => x.messageId === id);
const messageCount = async (s: Bed) => (await s.chat.page(P1, { limit: 100 })).length;
/** The service of a process whose named parts fail; it shares the store. */
const serviceWith = (s: Bed, over: Partial<OrchestratorDeps>) =>
  createOrchestratorService({ ...s.deps, ...over });
const stop = async (): Promise<never> => {
  throw new Error("stopped");
};
const noRedirects = (s: Bed) => serviceWith(s, { routing: { ...s.deps.routing, redirect: stop } });
/** `id` attached to `c1` and handed back. */
async function handedBack(s: Bed, id: string) {
  must(
    await routeMessage(s.deps, P1, {
      messageId: id,
      decision: "attach",
      target: "ref:change/c1@1",
      reason: "r",
      evidence: ["limit"],
    }),
  );
  must(await s.service.handBack(P1, id, "not ours"));
}

describe("asking", () => {
  test("Question is asked", async () => {
    const s = await setup();
    const id = await post(s);
    const question = must(await s.service.askClarification(P1, askInput(id)));
    expect(question).toMatchObject({
      author: "orchestrator",
      text: "Where should this go?",
      question: { messageId: id, attempt: 2, choices: CHOICES },
    });
    expect(question.thread).toBeUndefined();
    expect(await record(s, id)).toMatchObject({
      routing: { decision: "reply" },
      reason: "asked the user where it goes",
      redirects: [],
    });
    expect((await s.chat.get(P1, id))?.clarifiedAttempt).toBe(2);
    expect(await inputs(s)).toEqual([]);
    expect(s.shapings.all()).toEqual([]);
    expect(s.posted).toEqual([id, question.id]);
  });

  test("a refused question stores nothing", async () => {
    const s = await setup();
    s.changes.add({ id: "c9", projectId: P1, stage: "closed" });
    s.changes.add({ id: "c8", projectId: P2, stage: "started" });
    const attach = (id: string): RedirectTarget => ({
      decision: "attach",
      changeId: idOf("change", id),
    });
    const shaping: RedirectTarget = { decision: "shape", shapingId: idOf("shaping", "sh-9") };
    const id = await post(s);
    const cases: readonly [Partial<AskInput>, string][] = [
      // Closed change as a choice
      [{ choices: [attach("c9"), REPLY] }, "change-closed"],
      [{ choices: [attach("c8"), REPLY] }, "change-not-found"],
      [{ choices: [shaping, REPLY] }, "shaping-not-found"],
      [{ choices: [{ decision: "shape", title: " " }, REPLY] }, "invalid-routing"],
      [{ choices: [{ decision: "shape", title: "x".repeat(121) }, REPLY] }, "invalid-routing"],
      // Same choice twice
      [{ choices: [C1, C1] }, "invalid-routing"],
      [{ choices: [C1] }, "invalid-routing"],
      [{ choices: [...CHOICES, attach("c2"), shaping] }, "invalid-routing"],
      [{ issues: [12] }, "invalid-routing"],
      [{ question: " " }, "invalid-message"],
      [{ question: "x".repeat(501) }, "invalid-message"],
    ];
    for (const [over, expected] of cases) {
      expect(code(await s.service.askClarification(P1, askInput(id, over)))).toBe(expected);
    }
    expect(await messageCount(s)).toBe(1);
    expect(code(await s.routing.get(P1, id))).toBe("routing-not-found");
  });

  test("a repeated issue is refused before anything is stored", async () => {
    const s = await setup();
    const id = await post(s, `fix ${formatChip("#12", { kind: "issue", id: "12", version: 1 })}`);
    const twice = await s.service.askClarification(P1, askInput(id, { issues: [12, 12] }));
    expect(code(twice)).toBe("invalid-routing");
    expect(await messageCount(s)).toBe(1);
    const question = await ask(s, id, { issues: [12] });
    expect((await record(s, id)).current).toEqual({ decision: "reply", issues: [12] });
    must(await s.service.answerQuestion(P1, question, ATTACH));
    expect(Object.fromEntries(await s.routing.changeIssues(P1))).toEqual({ c1: [12] } as never);
  });

  test("an open Shaping can be a choice, a declined one not", async () => {
    const s = await setup();
    const opened = must(
      await s.shapings.open({
        projectId: P1,
        title: "t",
        sources: [{ kind: "message", messageId: "msg-0", version: "1" }],
        key: "t",
      }),
    );
    const choices: RedirectTarget[] = [{ decision: "shape", shapingId: opened.id }, REPLY];
    await ask(s, await post(s), { choices });
    s.shapings.close(opened.id);
    const other = await post(s, "another", "k2");
    expect(code(await s.service.askClarification(P1, askInput(other, { choices })))).toBe(
      "shaping-not-found",
    );
  });

  test("Replay after a crash", async () => {
    const s = await setup();
    const id = await post(s);
    const stopping = serviceWith(s, { routing: { ...s.deps.routing, record: stop } });
    await expect(stopping.askClarification(P1, askInput(id))).rejects.toThrow("stopped");
    expect(await messageCount(s)).toBe(2);
    const question = await ask(s, id);
    expect(await messageCount(s)).toBe(2);
    expect((await record(s, id)).redirects).toEqual([]);
    expect(s.posted).toEqual([id, question]);
  });

  test("Asking again after the reply was stored returns the same question", async () => {
    const s = await setup();
    const { id, question } = await asked(s);
    expect(await ask(s, id, { question: "Another text?", choices: [C1, REPLY] })).toBe(question);
    expect(await messageCount(s)).toBe(2);
    expect((await record(s, id)).redirects).toEqual([]);
    expect(s.posted).toEqual([id, question]);
  });

  test("Handed-back message", async () => {
    const s = await setup();
    const id = await post(s);
    await handedBack(s, id);
    const question = await ask(s, id);
    const stored = await record(s, id);
    expect(stored.redirects.map((r) => r.decision)).toEqual(["reply"]);
    expect(await s.chat.isHandedBack(P1, id, 3)).toBe(false);
    must(await s.service.answerQuestion(P1, question, SHAPE));
    expect((await record(s, id)).current.decision).toBe("shape");
  });

  test("a routed message without an open question is refused", async () => {
    const s = await setup();
    const id = await post(s);
    must(await s.service.routeFallback(P1, id, "r"));
    expect(code(await s.service.askClarification(P1, askInput(id)))).toBe("already-routed");
    expect(await messageCount(s)).toBe(1);
  });

  test("User already chose an answer", async () => {
    const s = await setup();
    const { id, question } = await asked(s);
    must(await s.service.answerQuestion(P1, question, ANSWER));
    expect(code(await s.service.askClarification(P1, askInput(id)))).toBe("already-routed");
    expect(await messageCount(s)).toBe(2);
  });

  test("Stop while asking about a handed-back message", async () => {
    const s = await setup();
    const id = await post(s);
    await handedBack(s, id);
    await expect(noRedirects(s).askClarification(P1, askInput(id))).rejects.toThrow("stopped");
    const [question] = await s.chat.unsettledQuestions(P1);
    must(await s.service.redirectMessage(P1, id, REPLY));
    expect(code(await s.service.answerQuestion(P1, question?.id ?? "", ATTACH))).toBe(
      "question-closed",
    );
    expect(submissions(s, id).filter((x) => x.attempt === 3)).toHaveLength(1);
    expect((await record(s, id)).redirects).toHaveLength(1);
  });
});

describe("picking", () => {
  test("Pick attaches the original message", async () => {
    const s = await setup();
    const { id, question } = await asked(s);
    const before = submissions(s, id).length;
    const picked = must(await s.service.answerQuestion(P1, question, ATTACH));
    expect(picked.routing.decision).toBe("reply");
    expect(picked.redirects).toMatchObject([{ decision: "attach", changeId: "c1" }]);
    expect(await inputs(s)).toEqual(["limit the logins"]);
    expect(submissions(s, id)).toHaveLength(before);
    expect(await settled(s, question)).toEqual({ target: C1, by: "user", done: true });
    expect(await s.chat.unsettledQuestions(P1)).toEqual([]);
  });

  test("Pick just answer", async () => {
    const s = await setup();
    const { id, question } = await asked(s);
    const picked = must(await s.service.answerQuestion(P1, question, ANSWER));
    expect(picked.redirects.map((r) => r.decision)).toEqual(["reply"]);
    expect(submissions(s, id).slice(1)).toEqual([
      { projectId: P1, messageId: id, attempt: 3, note: ANSWER_REDIRECT_REASON },
    ]);
    expect((await settled(s, question))?.done).toBe(true);
  });

  test("Two different picks at once", async () => {
    const s = await setup();
    const { id, question } = await asked(s);
    const results = await Promise.all([
      s.service.answerQuestion(P1, question, ATTACH),
      s.service.answerQuestion(P1, question, SHAPE),
    ]);
    expect(results.map(code)).toEqual(["ok", "question-closed"]);
    expect((await record(s, id)).redirects).toHaveLength(1);
    expect(s.shapings.all()).toEqual([]);
  });

  test("Same pick twice at once", async () => {
    const s = await setup();
    const { id, question } = await asked(s);
    const [a, b] = await Promise.all([
      s.service.answerQuestion(P1, question, ANSWER),
      s.service.answerQuestion(P1, question, ANSWER),
    ]);
    expect(must(a)).toEqual(must(b));
    expect((await record(s, id)).redirects).toHaveLength(1);
    expect(submissions(s, id)).toHaveLength(2);
  });

  test("Refused pick keeps the question open", async () => {
    const s = await setup();
    const { id, question } = await asked(s);
    const before = await record(s, id);
    s.changes.add({ id: "c1", projectId: P1, stage: "closed" });
    expect(code(await s.service.answerQuestion(P1, question, ATTACH))).toBe("change-closed");
    expect(await record(s, id)).toEqual(before);
    expect(await settled(s, question)).toBeUndefined();
    must(await s.service.answerQuestion(P1, question, SHAPE));
    expect(s.shapings.all().map((x) => x.title)).toEqual(["Login limits"]);
  });

  test("Unknown questions and choices are refused", async () => {
    const s = await setup();
    const { id, question } = await asked(s);
    expect(code(await s.service.answerQuestion(P1, "msg-9", ATTACH))).toBe("question-not-found");
    expect(code(await s.service.answerQuestion(P1, id, ATTACH))).toBe("question-not-found");
    expect(code(await s.service.answerQuestion(P2, question, ATTACH))).toBe("question-not-found");
    for (const choice of [3, -1, 0.5]) {
      expect(code(await s.service.answerQuestion(P1, question, choice))).toBe("invalid-routing");
    }
    expect((await record(s, id)).redirects).toEqual([]);
  });

  test("Redirect menu settles the question", async () => {
    const s = await setup();
    const { id, question } = await asked(s);
    const elsewhere: RedirectTarget = { decision: "shape", title: "Elsewhere" };
    must(await s.service.redirectMessage(P1, id, elsewhere));
    expect(await settled(s, question)).toEqual({ target: elsewhere, by: "user", done: true });
    expect(code(await s.service.answerQuestion(P1, question, ATTACH))).toBe("question-closed");
    expect((await record(s, id)).redirects).toHaveLength(1);
  });

  test("Late repeat of a pick", async () => {
    const s = await setup();
    const { id, question } = await asked(s);
    must(await s.service.answerQuestion(P1, question, ATTACH));
    must(await s.service.redirectMessage(P1, id, { decision: "shape", title: "Elsewhere" }));
    const repeated = must(await s.service.answerQuestion(P1, question, ATTACH));
    expect(repeated.current.decision).toBe("shape");
    expect(repeated.redirects).toHaveLength(2);
    expect(await inputs(s)).toHaveLength(1);
  });

  test("Pick on a question that never opened", async () => {
    const s = await setup();
    const id = await post(s);
    const stopping = serviceWith(s, { routing: { ...s.deps.routing, record: stop } });
    await expect(stopping.askClarification(P1, askInput(id))).rejects.toThrow("stopped");
    const [question] = await s.chat.unsettledQuestions(P1);
    expect(code(await s.service.answerQuestion(P1, question?.id ?? "", ATTACH))).toBe(
      "question-closed",
    );
    expect(code(await s.routing.get(P1, id))).toBe("routing-not-found");
    // the fallback of a lost run opens it
    must(await s.service.routeFallback(P1, id, "not routed by the orchestrator"));
    must(await s.service.answerQuestion(P1, question?.id ?? "", ATTACH));
  });
});

describe("a pick interrupted by a stop", () => {
  test("Pick after a stop", async () => {
    const s = await setup();
    const { id, question } = await asked(s);
    await expect(noRedirects(s).answerQuestion(P1, question, ATTACH)).rejects.toThrow("stopped");
    expect(await inputs(s)).toHaveLength(1);
    expect((await settled(s, question))?.done).toBe(false);
    await s.service.start();
    expect(await inputs(s)).toHaveLength(1);
    expect((await record(s, id)).redirects).toMatchObject([{ decision: "attach", changeId: "c1" }]);
    expect(await settled(s, question)).toEqual({ target: C1, by: "user", done: true });
  });

  test("a pick after a store failure behind the Input completes the first one", async () => {
    const s = await setup();
    const { id, question } = await asked(s);
    await expect(noRedirects(s).answerQuestion(P1, question, ATTACH)).rejects.toThrow("stopped");
    expect(code(await s.service.answerQuestion(P1, question, SHAPE))).toBe("question-closed");
    expect((await record(s, id)).redirects).toMatchObject([{ decision: "attach" }]);
    expect(await inputs(s)).toHaveLength(1);
    expect(s.shapings.all()).toEqual([]);
  });

  test("a pick whose redirect was stored is only marked done", async () => {
    const s = await setup();
    const { id, question } = await asked(s);
    const stopping = serviceWith(s, { chat: { ...s.chat, finishQuestions: stop } });
    await expect(stopping.answerQuestion(P1, question, ATTACH)).rejects.toThrow("stopped");
    must(await s.service.answerQuestion(P1, question, ATTACH));
    expect((await record(s, id)).redirects).toHaveLength(1);
    expect((await settled(s, question))?.done).toBe(true);
  });

  test("a claim refused at the start opens the question again", async () => {
    const s = await setup();
    const { id, question } = await asked(s);
    await expect(noRedirects(s).answerQuestion(P1, question, ATTACH)).rejects.toThrow("stopped");
    s.changes.add({ id: "c1", projectId: P1, stage: "closed" });
    await s.service.start();
    expect(await settled(s, question)).toBeUndefined();
    must(await s.service.answerQuestion(P1, question, SHAPE));
    expect((await record(s, id)).redirects).toMatchObject([{ decision: "shape" }]);
  });

  test("Other choice after a change closed", async () => {
    const s = await setup();
    const id = await post(s);
    const C2: RedirectTarget = { decision: "attach", changeId: idOf("change", "c2") };
    const question = await ask(s, id, { choices: [C1, C2] });
    await expect(noRedirects(s).answerQuestion(P1, question, 0)).rejects.toThrow("stopped");
    expect(await inputs(s, "s1")).toHaveLength(1);
    s.changes.add({ id: "c1", projectId: P1, stage: "closed" });
    await s.service.start();
    must(await s.service.answerQuestion(P1, question, 1));
    expect(await inputs(s, "s2")).toEqual(["limit the logins"]);
    expect((await record(s, id)).current).toMatchObject({ decision: "attach", changeId: "c2" });
  });

  /** A pick of `Login limits` for a message with an issue, stopped after its Shaping was opened. */
  async function stoppedAfterOpening(s: Bed) {
    s.forge.setIssue(12, { title: "Per-IP cap", body: "" });
    const id = await post(s, `fix ${formatChip("#12", { kind: "issue", id: "12", version: 1 })}`);
    const question = await ask(s, id);
    await expect(noRedirects(s).answerQuestion(P1, question, SHAPE)).rejects.toThrow("stopped");
    expect(titles(s)).toEqual(["Login limits"]);
    return { id, question };
  }
  const titles = (s: Bed) => s.shapings.all().map((x) => x.title);
  const OTHER: RedirectTarget = { decision: "shape", title: "Other limits" };

  test("Other title after a refused completion", async () => {
    const s = await setup();
    const { id, question } = await stoppedAfterOpening(s);
    s.forge.refuse("unavailable");
    await s.service.start();
    expect(await settled(s, question)).toBeUndefined();
    s.forge.refuse(undefined);
    const redirected = must(await s.service.redirectMessage(P1, id, OTHER));
    expect(redirected.redirects.map((r) => r.decision)).toEqual(["shape"]);
    expect(titles(s)).toEqual(["Login limits", "Other limits"]);
    const opened = s.shapings.all()[1]?.id ?? idOf("shaping", "none");
    expect(s.shapings.sourcesOf(opened)).toMatchObject([
      { kind: "message", messageId: id },
      { kind: "issue", number: 12 },
    ]);
    expect(await settled(s, question)).toEqual({ target: OTHER, by: "user", done: true });
  });

  test("Other title after the opened Shaping was declined", async () => {
    const s = await setup();
    const { id, question } = await stoppedAfterOpening(s);
    s.shapings.close(s.shapings.all()[0]?.id ?? idOf("shaping", "none"));
    await s.service.start();
    expect(await settled(s, question)).toBeUndefined();
    must(await s.service.redirectMessage(P1, id, OTHER));
    expect(titles(s)).toEqual(["Login limits", "Other limits"]);
    const opened = s.shapings.all()[1]?.id ?? idOf("shaping", "none");
    expect(s.shapings.sourcesOf(opened)).toMatchObject([
      { kind: "message", messageId: id },
      { kind: "issue", number: 12 },
    ]);
  });

  test("a pick stopped after its Shaping was opened is completed on that Shaping", async () => {
    const s = await setup();
    const { id, question } = await stoppedAfterOpening(s);
    await s.service.start();
    expect(titles(s)).toEqual(["Login limits"]);
    expect((await record(s, id)).redirects.map((r) => r.decision)).toEqual(["shape"]);
    expect(await settled(s, question)).toEqual({ target: LIMITS, by: "user", done: true });
  });

  test("a claim that cannot be read stops neither the start nor the other claims", async () => {
    const s = await setup();
    const broken = await asked(s);
    const other = await post(s, "another", "k2");
    const question = await ask(s, other);
    await s.chat.claimQuestion(P1, broken.id, 2, C1, "user");
    await s.chat.claimQuestion(P1, other, 2, C1, "user");
    await s.db
      .updateTable("orchestrator_clarifications")
      .set({ settled_target: "{" })
      .where("message_id", "=", broken.id)
      .execute();
    await s.service.start();
    expect((await settled(s, question))?.done).toBe(true);
    expect(JSON.stringify(s.logger.logs)).toContain(broken.question);
  });

  test("Just answer is completed after a stop between its redirect and its mark", async () => {
    const s = await setup();
    const { id, question } = await asked(s);
    const stopping = serviceWith(s, { chat: { ...s.chat, markHandedBack: stop } });
    await expect(stopping.answerQuestion(P1, question, ANSWER)).rejects.toThrow("stopped");
    expect(submissions(s, id)).toHaveLength(1);
    await s.service.start();
    expect(submissions(s, id).slice(1)).toEqual([
      { projectId: P1, messageId: id, attempt: 3, note: ANSWER_REDIRECT_REASON },
    ]);
    expect((await record(s, id)).redirects).toHaveLength(1);
    expect((await settled(s, question))?.done).toBe(true);
    await s.service.start();
    expect(submissions(s, id)).toHaveLength(2);
  });

  test("Just answer stopped after its mark is submitted once by the start", async () => {
    const s = await setup();
    const { id, question } = await asked(s);
    const stopping = serviceWith(s, {
      chat: { ...s.chat, finishQuestions: stop },
      conversation: { ...s.conversation, submitMessage: stop },
    });
    await expect(stopping.answerQuestion(P1, question, ANSWER)).rejects.toThrow("stopped");
    await s.service.start();
    expect(submissions(s, id).filter((x) => x.attempt === 3)).toHaveLength(1);
    expect((await settled(s, question))?.done).toBe(true);
  });

  test("a typed reply is completed without a submission", async () => {
    for (const redirectStored of [false, true]) {
      const s = await setup();
      const { id, question } = await asked(s);
      await s.chat.claimQuestion(P1, id, 2, REPLY, "orchestrator");
      if (redirectStored) must(await s.routing.redirect(P1, id, { decision: "reply" }));
      await s.service.start();
      expect((await record(s, id)).redirects.map((r) => r.decision)).toEqual(["reply"]);
      expect(submissions(s, id)).toHaveLength(1);
      expect((await settled(s, question))?.done).toBe(true);
      await s.dispose();
      current = undefined;
    }
  });

  test("one failing claim does not stop the start", async () => {
    const s = await setup();
    const first = await asked(s);
    const second = await post(s, "secret second", "k2");
    const secondQuestion = await ask(s, second);
    await s.chat.claimQuestion(P1, first.id, 2, C1, "user");
    await s.chat.claimQuestion(P1, second, 2, LIMITS, "user");
    const pending = await s.chat.insert({
      projectId: P1,
      author: "user",
      text: "secret pending",
      references: [],
      widgets: [],
      key: "k3",
      at: s.clock.now(),
    });
    const redirect: OrchestratorDeps["routing"]["redirect"] = async (p, m, ...rest) => {
      if (m === second) throw new Error("secret detail");
      return s.deps.routing.redirect(p, m, ...rest);
    };
    await serviceWith(s, { routing: { ...s.deps.routing, redirect } }).start();
    expect((await settled(s, first.question))?.done).toBe(true);
    expect((await settled(s, secondQuestion))?.done).toBe(false);
    expect(submissions(s, pending.message.id)).toHaveLength(1);
    const logs = JSON.stringify(s.logger.logs);
    expect(logs).toContain(secondQuestion);
    expect(logs).not.toContain("secret");
  });

  test("nothing is routed while an earlier pick cannot be completed", async () => {
    const s = await setup();
    const { id, question } = await asked(s);
    const throwing = noRedirects(s);
    await expect(throwing.answerQuestion(P1, question, ATTACH)).rejects.toThrow("stopped");
    const routeArgs = {
      messageId: id,
      decision: "reply",
      reason: "r",
      evidence: ["limit"],
    } satisfies Parameters<typeof routeMessage>[2];
    const attempts = (over: Partial<OrchestratorDeps>) => {
      const service = serviceWith(s, over);
      return [
        () => service.redirectMessage(P1, id, LIMITS),
        () => service.answerQuestion(P1, question, SHAPE),
        () => service.routeFallback(P1, id, "r"),
        () => service.askClarification(P1, askInput(id)),
        () => routeMessage({ ...s.deps, ...over }, P1, routeArgs),
      ];
    };
    for (const run of attempts({ routing: { ...s.deps.routing, redirect: stop } })) {
      await expect(run()).rejects.toThrow("stopped");
    }
    const get = async () => err(domainError("store-failed", "down"));
    for (const run of attempts({ routing: { ...s.deps.routing, get } })) {
      expect(code(await run())).toBe("store-failed");
    }
    expect((await record(s, id)).redirects).toEqual([]);
    expect(s.shapings.all()).toEqual([]);
    expect(await settled(s, question)).toMatchObject({ target: C1, done: false });
  });
});
