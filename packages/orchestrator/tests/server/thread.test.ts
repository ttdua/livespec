import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { domainError, err, idOf } from "@livespec/contracts";
import { formatChip } from "@livespec/references";
import type { ChatMessage } from "../../src/domain/message.ts";
import { seedRouted, storeUser } from "../testing/seed-history.ts";
import { P1, P2, setupOrchestrator, type OrchestratorTestbed } from "../testing/testbed.ts";
import { dispatchUserMessage, resumePending } from "../../src/server/thread.ts";

let current: OrchestratorTestbed | undefined;
const setup = async () => (current = await setupOrchestrator());
afterEach(() => current?.dispose());

const must = <T>(r: { ok: true; value: T } | { ok: false; error: { code: string } }): T => {
  if (!r.ok) throw new Error(`unexpected ${r.error.code}`);
  return r.value;
};

describe("thread replies", () => {
  test("Reply under a started change is forwarded verbatim", async () => {
    const s = await setup();
    const c1 = s.changes.add({ id: "c1", projectId: P1, stage: "started", mainSession: "s1" });
    const m = must(
      await s.service.postUserMessage({
        projectId: P1,
        text: "use 429 not 503",
        thread: { kind: "change", id: c1 },
        key: "k1",
      }),
    );
    const inputs = await s.queue.list({ sessionId: idOf("session", "s1") });
    expect(inputs.map((i) => [i.class, i.text])).toEqual([["instruction", "use 429 not 503"]]);
    const record = must(await s.routing.get(P1, m.id));
    expect(record).toMatchObject({
      routing: { decision: "attach", changeId: c1, inputId: inputs[0]?.id },
      reason: "reply in thread",
      evidence: ["use 429 not 503"],
    });
    expect(s.conversation.submissions).toEqual([]);
  });

  test("Reply under a change not started amends its context", async () => {
    const s = await setup();
    const c2 = s.changes.add({ id: "c2", projectId: P1, stage: "not-started" });
    const m = must(
      await s.service.postUserMessage({
        projectId: P1,
        text: "cover the CLI too",
        thread: { kind: "change", id: c2 },
        key: "k1",
      }),
    );
    expect(s.changes.notesOf(c2).at(-1)).toBe("cover the CLI too");
    expect(await s.queue.list({ projectId: P1 })).toHaveLength(0);
    expect(must(await s.routing.get(P1, m.id)).routing).toEqual({
      decision: "attach",
      changeId: c2,
    });
    expect(s.conversation.submissions).toEqual([]);
  });

  test("Reply under a closed change goes to the orchestrator", async () => {
    const s = await setup();
    const c3 = s.changes.add({ id: "c3", projectId: P1, stage: "closed" });
    const m = must(
      await s.service.postUserMessage({
        projectId: P1,
        text: "one more thing",
        thread: { kind: "change", id: c3 },
        key: "k1",
      }),
    );
    expect((await s.routing.get(P1, m.id)).ok).toBe(false);
    expect(s.conversation.submissions).toEqual([{ projectId: P1, messageId: m.id, attempt: 1 }]);
  });

  test("A refused forward goes to the orchestrator", async () => {
    const s = await setup();
    const c1 = s.changes.add({ id: "c1", projectId: P1, stage: "started" });
    s.changes.refuseEnsure("session-unavailable");
    const m = must(
      await s.service.postUserMessage({
        projectId: P1,
        text: "hello",
        thread: { kind: "change", id: c1 },
        key: "k1",
      }),
    );
    expect((await s.routing.get(P1, m.id)).ok).toBe(false);
    expect(s.conversation.submissions).toHaveLength(1);
  });

  test("Reply in a Shaping thread adds a message source and records shape", async () => {
    const s = await setup();
    const sh = must(
      await s.shapings.open({
        projectId: P1,
        title: "Rate limits",
        sources: [{ kind: "message", messageId: "msg-0", version: "1" }],
        key: "route:p1:msg-0",
      }),
    );
    const m = must(
      await s.service.postUserMessage({
        projectId: P1,
        text: "also login",
        thread: { kind: "shaping", id: sh.id },
        key: "k1",
      }),
    );
    expect(s.shapings.sourcesOf(sh.id)).toContainEqual({
      kind: "message",
      messageId: m.id,
      version: "1",
      content: "also login",
    });
    expect(must(await s.routing.get(P1, m.id))).toMatchObject({
      routing: { decision: "shape" },
      reason: "reply in thread",
      evidence: ["also login"],
    });
    expect(s.conversation.submissions).toEqual([]);
  });

  test("Reply in a closed Shaping thread goes to the orchestrator", async () => {
    const s = await setup();
    const sh = must(
      await s.shapings.open({
        projectId: P1,
        title: "Rate limits",
        sources: [{ kind: "message", messageId: "msg-0", version: "1" }],
        key: "k",
      }),
    );
    s.shapings.close(sh.id);
    const m = must(
      await s.service.postUserMessage({
        projectId: P1,
        text: "late",
        thread: { kind: "shaping", id: sh.id },
        key: "k1",
      }),
    );
    expect((await s.routing.get(P1, m.id)).ok).toBe(false);
    expect(s.conversation.submissions).toHaveLength(1);
  });

  test("Thread reply after a restart", async () => {
    const s = await setup();
    const c1 = s.changes.add({ id: "c1", projectId: P1, stage: "started", mainSession: "s1" });
    // stored, process stopped before routing
    const stored = await s.chat.insert({
      projectId: P1,
      author: "user",
      text: "use 429 not 503",
      references: [],
      widgets: [],
      thread: { kind: "change", id: c1 },
      key: "k1",
      at: s.clock.now(),
    });
    await s.service.start();
    await s.service.start();
    const inputs = await s.queue.list({ sessionId: idOf("session", "s1") });
    expect(inputs).toHaveLength(1);
    expect(must(await s.routing.get(P1, stored.message.id)).routing.inputId).toBe(inputs[0]?.id);
    expect(s.conversation.submissions).toEqual([]);
  });

  test("Crash between the Input and its record leaves one Input and one record", async () => {
    const s = await setup();
    const c1 = s.changes.add({ id: "c1", projectId: P1, stage: "started", mainSession: "s1" });
    const stored = await s.chat.insert({
      projectId: P1,
      author: "user",
      text: "hello",
      references: [],
      widgets: [],
      thread: { kind: "change", id: c1 },
      key: "k1",
      at: s.clock.now(),
    });
    must(
      await s.queue.enqueue({
        projectId: P1,
        sessionId: idOf("session", "s1"),
        class: "instruction",
        text: "hello",
        idempotencyKey: `chat:p1:${stored.message.id}:1:c1`,
      }),
    );
    await s.service.start();
    expect(await s.queue.list({ projectId: P1 })).toHaveLength(1);
    expect((await s.routing.get(P1, stored.message.id)).ok).toBe(true);
  });
});

describe("thread replies with an issue", () => {
  const text = `also ${formatChip("#12", { kind: "issue", id: "12", version: 1 })}`;

  async function shapingThread() {
    const s = await setup();
    const sh = must(
      await s.shapings.open({
        projectId: P1,
        title: "Rate limits",
        sources: [{ kind: "message", messageId: "msg-0", version: "1" }],
        key: "k",
      }),
    );
    const post = () =>
      s.service.postUserMessage({
        projectId: P1,
        text,
        thread: { kind: "shaping", id: sh.id },
        key: "k1",
      });
    return { s, sh, post };
  }

  test("Reply with an issue in a Shaping's thread", async () => {
    const { s, sh, post } = await shapingThread();
    s.forge.setIssue(12, { title: "Per-IP cap", body: "Limit requests per IP" });
    const m = must(await post());
    const added = s.shapings.sourcesOf(sh.id).slice(1);
    expect(added).toMatchObject([
      { kind: "message", messageId: m.id },
      { kind: "issue", number: 12, content: "Limit requests per IP" },
    ]);
    expect(added.map((x) => x.tags)).toEqual([undefined, undefined]);
    expect(must(await s.routing.get(P1, m.id)).routing).toEqual({ decision: "shape" });
  });

  test("Reply in a Shaping's thread while the forge fails", async () => {
    const { s, sh, post } = await shapingThread();
    s.forge.refuse("unavailable");
    const m = must(await post());
    expect(s.shapings.sourcesOf(sh.id)).toHaveLength(1);
    expect((await s.routing.get(P1, m.id)).ok).toBe(false);
    expect(s.conversation.submissions).toEqual([{ projectId: P1, messageId: m.id, attempt: 1 }]);
  });

  test("a refused addition is logged with ids and the code only", async () => {
    const { s, sh, post } = await shapingThread();
    s.forge.setIssue(12, { title: "Secret title", body: "Secret body" });
    s.deps.shapings.addSources = async () => err(domainError("shaping-closed", "Secret title"));
    const m = must(await post());
    const warnings = s.logger.logs.filter((l) => l.level === "warn");
    expect(warnings.map((l) => l.fields)).toEqual([
      { projectId: P1, messageId: m.id, shapingId: sh.id, code: "shaping-closed" },
    ]);
    expect(JSON.stringify(s.logger.logs)).not.toContain("Secret");
    expect(s.conversation.submissions).toEqual([{ projectId: P1, messageId: m.id, attempt: 1 }]);
  });

  test("Forge that does not answer", async () => {
    const { s, sh, post } = await shapingThread();
    s.forge.setIssue(12, "never");
    const armed = spyOn(s.timers, "setTimeout");
    const posting = post();
    await s.forge.hung;
    expect(armed.mock.calls.map(([, ms]) => ms)).toEqual([10_000]);
    s.timers.runPending();
    const m = must(await posting);
    expect(s.shapings.sourcesOf(sh.id)).toHaveLength(1);
    expect(s.conversation.submissions).toEqual([{ projectId: P1, messageId: m.id, attempt: 1 }]);
  });

  test("Replay after the sources were stored", async () => {
    const { s, sh } = await shapingThread();
    const { message: stored } = await s.chat.insert({
      projectId: P1,
      author: "user",
      text,
      references: [{ kind: "issue", id: "12", version: 1 }],
      widgets: [],
      thread: { kind: "shaping", id: sh.id },
      key: "k1",
      at: s.clock.now(),
    });
    // The sources were stored, the process stopped before the routing was recorded.
    await s.shapings.addSources(sh.id, [{ kind: "message", messageId: stored.id, version: "1" }]);
    s.forge.refuse("unavailable");
    await s.service.start();
    expect(must(await s.routing.get(P1, stored.id)).routing).toEqual({ decision: "shape" });
    expect(s.shapings.sourcesOf(sh.id)).toHaveLength(2);
    expect(s.forge.resolutions).toBe(0);
  });
});

test("a thread reply routed while its dispatch waited is not forwarded again", async () => {
  const s = await setup();
  const c1 = s.changes.add({ id: "c1", projectId: P1, stage: "started", mainSession: "s1" });
  const reply = await storeUser(s, P1, "r", { kind: "change", id: c1 });
  const holding = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const held = s.deps.messageLock(P1, reply.id, async () => {
    holding.resolve();
    await release.promise;
    const routing = { decision: "reply" };
    const evidence = [reply.text];
    must(
      await s.routing.record({
        projectId: P1,
        messageId: reply.id,
        routing,
        reason: "r",
        evidence,
      }),
    );
  });
  await holding.promise;
  const dispatched = dispatchUserMessage(s.deps, reply);
  release.resolve();
  await Promise.all([held, dispatched]);
  expect(await s.queue.list({ projectId: P1 })).toEqual([]);
  expect(s.conversation.submissions).toEqual([]);
});

async function resumeCost(s: OrchestratorTestbed): Promise<number> {
  s.storeQueries.reset();
  await resumePending(s.deps);
  return s.storeQueries.count;
}

describe("restart sweep cost", () => {
  const costWith = async (routed: number) => {
    const s = await setup();
    const c1 = s.changes.add({ id: "c1", projectId: P1, stage: "started", mainSession: "s1" });
    await seedRouted(s, P1, routed, { submitted: false, thread: c1 });
    const lone = await storeUser(s, P1, "lone", { kind: "change", id: c1 });
    const first = await resumeCost(s);
    expect(must(await s.routing.get(P1, lone.id)).routing.decision).toBe("attach");
    const second = await resumeCost(s);
    await s.dispose();
    current = undefined;
    return { first, second };
  };

  test("Restart cost does not grow with routed replies", async () => {
    const one = await costWith(1);
    const many = await costWith(1000);
    expect(many.first).toBe(one.first);
    expect(many.second).toBe(one.second);
  });

  test("Crash between the routing and the restart", async () => {
    const s = await setup();
    const c1 = s.changes.add({ id: "c1", projectId: P1, stage: "started", mainSession: "s1" });
    const stored = await storeUser(s, P1, "k1", { kind: "change", id: c1 });
    // the record is stored, the process stopped before the marker
    must(
      await s.routing.record({
        projectId: P1,
        messageId: stored.id,
        routing: { decision: "attach", changeId: c1 },
        reason: "reply in thread",
        evidence: [stored.text],
      }),
    );
    const empty = await setupOrchestrator();
    const emptyCost = await resumeCost(empty);
    await empty.dispose();
    await resumeCost(s);
    expect(await s.queue.list({ projectId: P1 })).toHaveLength(0);
    expect((await s.routing.get(P1, stored.id)).ok).toBe(true);
    const record = must(await s.routing.get(P1, stored.id));
    expect(record.redirects).toEqual([]);
    expect(await resumeCost(s)).toBe(emptyCost);
    expect(await s.queue.list({ projectId: P1 })).toHaveLength(0);
  });

  test("Upgrade: routed messages without a marker", async () => {
    const s = await setup();
    const c1 = s.changes.add({ id: "c1", projectId: P1, stage: "started", mainSession: "s1" });
    await seedRouted(s, P1, 30, { submitted: false, thread: c1 });
    await seedRouted(s, P1, 30, { submitted: true });
    await s.db.updateTable("orchestrator_chat_messages").set({ routed_attempt: null }).execute();
    const empty = await setupOrchestrator();
    const emptyCost = await resumeCost(empty);
    await empty.dispose();
    await resumeCost(s);
    expect(s.conversation.submissions).toEqual([]);
    expect(await s.queue.list({ projectId: P1 })).toHaveLength(0);
    expect(await resumeCost(s)).toBe(emptyCost);
  });

  test("Restart sweep crosses pages", async () => {
    const s = await setup();
    const c1 = s.changes.add({ id: "c1", projectId: P1, stage: "started", mainSession: "s1" });
    const c2 = s.changes.add({ id: "c2", projectId: P2, stage: "started", mainSession: "s2" });
    const topLevel: ChatMessage[] = [];
    for (let i = 0; i < 250; i += 1) topLevel.push(await storeUser(s, P1, `top${i}`));
    const replies: ChatMessage[] = [];
    for (let i = 0; i < 150; i += 1) {
      const p = i < 100 ? P1 : P2;
      const thread = { kind: "change" as const, id: p === P1 ? c1 : c2 };
      replies.push(await storeUser(s, p, `reply${i}`, thread));
    }
    await resumePending(s.deps);
    for (const m of replies) {
      expect(must(await s.routing.get(m.projectId, m.id)).routing.decision).toBe("attach");
    }
    expect(await s.queue.list({ projectId: P1 })).toHaveLength(100);
    expect(await s.queue.list({ projectId: P2 })).toHaveLength(50);
    expect(s.conversation.submissions.map((x) => x.messageId)).toEqual(topLevel.map((m) => m.id));
  });

  test("Pending read cost does not grow with submitted messages", async () => {
    const countWith = async (n: number) => {
      const s = await setup();
      await seedRouted(s, P1, n, { submitted: true });
      const pending = await storeUser(s, P1, "pending");
      s.storeQueries.reset();
      const read = await s.chat.pendingSubmissions(P1);
      const count = s.storeQueries.count;
      expect(read.map((r) => r.message.id)).toEqual([pending.id]);
      await s.dispose();
      current = undefined;
      return count;
    };
    expect(await countWith(1000)).toBe(await countWith(1));
  });
});
