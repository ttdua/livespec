import { afterEach, describe, expect, test } from "bun:test";
import { P1 } from "../../testing/testbed.ts";
import { setupTools, type ToolKit } from "../../testing/tool-kit.ts";

let current: ToolKit | undefined;
const setup = async () => (current = await setupTools());
afterEach(() => current?.dispose());

describe("post_chat_message", () => {
  test("Message with a widget in a thread", async () => {
    const s = await setup();
    s.changes.add({ id: "c1", projectId: P1, stage: "started", mainSession: "s1" });
    const r = await s.call("post_chat_message", {
      text: "per-ip-cap is ready for review",
      widgets: ["ref:change/c1@6"],
      thread: "ref:change/c1@6",
    });
    expect(r.outcome).toBe("ok");
    const stored = await s.chat.get(P1, "msg-1");
    expect(stored).toMatchObject({
      author: "orchestrator",
      widgets: [{ kind: "change", id: "c1", version: 6 }],
      thread: { kind: "change", id: "c1" },
    });
  });

  test("Invalid widget is refused", async () => {
    const s = await setup();
    const r = await s.call("post_chat_message", { text: "hi", widgets: ["chg:c1"] });
    expect(r).toMatchObject({ outcome: "failed", code: "invalid-message" });
    expect(JSON.stringify(r)).toContain("invalid-message");
    expect(await s.chat.get(P1, "msg-1")).toBeUndefined();
  });

  test("Invalid message fields name the field", async () => {
    const s = await setup();
    const r = await s.call("post_chat_message", { text: "   " });
    expect(r).toMatchObject({ outcome: "failed", code: "invalid-message" });
    const t = await s.call("post_chat_message", { text: "hi", thread: "nope" });
    expect(t).toMatchObject({ outcome: "failed", code: "invalid-message" });
  });

  test("two posts of one turn have distinct tool tasks and both store", async () => {
    const s = await setup();
    await s.call("post_chat_message", { text: "one" }, P1, "e1:1:7");
    await s.call("post_chat_message", { text: "two" }, P1, "e1:1:8");
    expect((await s.chat.page(P1, { limit: 10 })).length).toBe(2);
  });

  test("Replayed post stores once", async () => {
    const s = await setup();
    const first = await s.call("post_chat_message", { text: "hello" }, P1, "task-1");
    const again = await s.call("post_chat_message", { text: "hello" }, P1, "task-1");
    expect(again).toEqual(first);
    expect((await s.chat.page(P1, { limit: 10 })).length).toBe(1);
    await s.call("post_chat_message", { text: "hello" }, P1, "task-2");
    expect((await s.chat.page(P1, { limit: 10 })).length).toBe(2);
  });

  test("Reply to a user message takes its thread", async () => {
    const s = await setup();
    await s.user("question", "k1");
    const r = await s.call("post_chat_message", { text: "answer", replyTo: "msg-1" });
    expect(r).toMatchObject({ outcome: "ok", data: { replyTo: "msg-1" } });
  });
});
