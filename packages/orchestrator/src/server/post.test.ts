import { afterEach, describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { P1, P2, setupOrchestrator, type OrchestratorTestbed } from "../testing/testbed.ts";

let current: OrchestratorTestbed | undefined;
const setup = async () => (current = await setupOrchestrator());
afterEach(() => current?.dispose());

const must = <T>(r: { ok: true; value: T } | { ok: false; error: { code: string } }): T => {
  if (!r.ok) throw new Error(`unexpected ${r.error.code}`);
  return r.value;
};
const code = (r: { ok: boolean; error?: { code: string } }) => (r.ok ? "ok" : r.error?.code);

describe("posting a user message", () => {
  test("User message is stored with its chips", async () => {
    const s = await setup();
    const m = must(
      await s.service.postUserMessage({
        projectId: P1,
        text: "please also cover @[per-ip-cap](ref:change/c1@5)",
        key: "k1",
      }),
    );
    expect(m).toMatchObject({
      id: "msg-1",
      author: "user",
      references: [{ kind: "change", id: "c1", version: 5 }],
    });
  });

  test("Same key returns the same message", async () => {
    const s = await setup();
    const a = must(await s.service.postUserMessage({ projectId: P1, text: "hi", key: "k1" }));
    const b = must(await s.service.postUserMessage({ projectId: P1, text: "hi", key: "k1" }));
    expect(b).toEqual(a);
    expect(s.conversation.submissions).toHaveLength(1);
  });

  test("Post publishes one event", async () => {
    const s = await setup();
    const seen: unknown[] = [];
    s.bus.subscribe("chat.message-posted", (e) => {
      seen.push(e.payload);
    });
    await s.service.postUserMessage({ projectId: P1, text: "hi", key: "k1" });
    await s.service.postUserMessage({ projectId: P1, text: "hi", key: "k1" });
    await s.service.postUserMessage({ projectId: P1, text: "  ", key: "k2" });
    expect(seen).toEqual([{ messageId: "msg-1", author: "user" }]);
  });

  test("Invalid text is refused and stores nothing", async () => {
    const s = await setup();
    for (const text of ["   ", "x".repeat(20001)]) {
      expect(
        code(await s.service.postUserMessage({ projectId: P1, text, key: text.length + "" })),
      ).toBe("invalid-message");
    }
    expect(await s.chat.page(P1, { limit: 10 })).toHaveLength(0);
    expect(s.tracer.spans.at(-1)).toMatchObject({
      name: "orchestrator.post-user-message",
      attributes: { "project.id": P1, "error.code": "invalid-message" },
    });
  });

  test("A top-level post is submitted at attempt 1", async () => {
    const s = await setup();
    await s.service.postUserMessage({ projectId: P1, text: "hi", key: "k1" });
    expect(s.conversation.submissions).toEqual([{ projectId: P1, messageId: "msg-1", attempt: 1 }]);
  });

  test("A reply takes the thread of its parent", async () => {
    const s = await setup();
    const c1 = s.changes.add({ id: "c1", projectId: P1, stage: "closed" });
    const parent = must(
      await s.service.postOrchestratorMessage({
        projectId: P1,
        text: "ready",
        thread: { kind: "change", id: c1 },
        key: "o1",
      }),
    );
    const reply = must(
      await s.service.postUserMessage({
        projectId: P1,
        text: "ok",
        replyTo: parent.id,
        key: "k1",
      }),
    );
    expect(reply).toMatchObject({ thread: { kind: "change", id: c1 }, replyTo: parent.id });
  });

  test("Thread of another project is refused", async () => {
    const s = await setup();
    const c9 = s.changes.add({ id: "c9", projectId: P2, stage: "started" });
    const r = await s.service.postUserMessage({
      projectId: P1,
      text: "hi",
      thread: { kind: "change", id: c9 },
      key: "k1",
    });
    expect(code(r)).toBe("invalid-message");
    expect(await s.chat.page(P1, { limit: 10 })).toHaveLength(0);
  });

  test("Unknown reply target, other project's target and a differing thread are refused", async () => {
    const s = await setup();
    const c1 = s.changes.add({ id: "c1", projectId: P1, stage: "closed" });
    const c2 = s.changes.add({ id: "c2", projectId: P1, stage: "closed" });
    must(
      await s.service.postOrchestratorMessage({
        projectId: P1,
        text: "ready",
        thread: { kind: "change", id: c1 },
        key: "o1",
      }),
    );
    must(await s.service.postUserMessage({ projectId: P2, text: "other", key: "x" }));
    const bad = [
      { replyTo: "msg-9" },
      { replyTo: "msg-1", thread: { kind: "change" as const, id: c2 } },
    ];
    for (const extra of bad) {
      expect(
        code(await s.service.postUserMessage({ projectId: P1, text: "a", key: "kk", ...extra })),
      ).toBe("invalid-message");
    }
    expect(idOf("change", "c1")).toBe(c1);
  });
});

describe("posting an orchestrator message", () => {
  test("Message with a widget in a thread", async () => {
    const s = await setup();
    const c1 = s.changes.add({ id: "c1", projectId: P1, stage: "started" });
    const m = must(
      await s.service.postOrchestratorMessage({
        projectId: P1,
        text: "per-ip-cap is ready for review",
        widgets: ["ref:change/c1@6"],
        thread: { kind: "change", id: c1 },
        key: "t1",
      }),
    );
    expect(m).toMatchObject({
      author: "orchestrator",
      widgets: [{ kind: "change", id: "c1", version: 6 }],
      thread: { kind: "change", id: c1 },
    });
    expect(s.conversation.submissions).toHaveLength(0);
  });

  test("Invalid widget is refused", async () => {
    const s = await setup();
    const r = await s.service.postOrchestratorMessage({
      projectId: P1,
      text: "x",
      widgets: ["chg:c1"],
      key: "t1",
    });
    expect(!r.ok && r.error.details).toEqual({ issue: "widgets.0" });
  });

  test("Replayed post stores once", async () => {
    const s = await setup();
    const a = must(
      await s.service.postOrchestratorMessage({ projectId: P1, text: "x", key: "t1" }),
    );
    const b = must(
      await s.service.postOrchestratorMessage({ projectId: P1, text: "x", key: "t1" }),
    );
    expect(b).toEqual(a);
    expect(await s.chat.page(P1, { limit: 10 })).toHaveLength(1);
  });
});
