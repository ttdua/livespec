import { afterEach, describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { P1, setupOrchestrator, type OrchestratorTestbed } from "../testing/testbed.ts";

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
        idempotencyKey: `chat:p1:${stored.message.id}:1`,
      }),
    );
    await s.service.start();
    expect(await s.queue.list({ projectId: P1 })).toHaveLength(1);
    expect((await s.routing.get(P1, stored.message.id)).ok).toBe(true);
  });
});
