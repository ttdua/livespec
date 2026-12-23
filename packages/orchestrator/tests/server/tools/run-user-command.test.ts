import { afterEach, describe, expect, test } from "bun:test";
import { P1, P2 } from "../../testing/testbed.ts";
import { setupTools, type ToolKit } from "../../testing/tool-kit.ts";

let current: ToolKit | undefined;
const setup = async () => (current = await setupTools());
afterEach(() => current?.dispose());

const cmd = (action: string, extra: object = {}) => ({
  messageId: "msg-1",
  action,
  target: "ref:change/c1@1",
  ...extra,
});
const code = (r: { outcome: string; code?: string }) =>
  r.outcome === "failed" ? r.code : r.outcome;

describe("run_user_command", () => {
  test("Pause asked by the user", async () => {
    const s = await setup();
    s.changes.add({ id: "c1", projectId: P1, stage: "started", mainSession: "s1" });
    await s.user("pause per-ip-cap", "k1");
    expect((await s.call("run_user_command", cmd("pause"))).outcome).toBe("ok");
    expect(s.changes.commands).toEqual(["pause:c1"]);
  });

  test("set-priority passes the priority and needs one", async () => {
    const s = await setup();
    s.changes.add({ id: "c1", projectId: P1, stage: "started", mainSession: "s1" });
    await s.user("make it urgent", "k1");
    expect(code(await s.call("run_user_command", cmd("set-priority")))).toBe("invalid-message");
    expect(
      (await s.call("run_user_command", cmd("set-priority", { priority: "urgent" }))).outcome,
    ).toBe("ok");
    expect(s.changes.commands).toEqual(["set-priority:c1:urgent"]);
  });

  test("Command without a user message is refused", async () => {
    const s = await setup();
    s.changes.add({ id: "c1", projectId: P1, stage: "started", mainSession: "s1" });
    await s.service.postOrchestratorMessage({ projectId: P1, text: "hi", key: "o1" });
    expect(code(await s.call("run_user_command", cmd("pause")))).toBe("message-not-found");
    expect(code(await s.call("run_user_command", { ...cmd("pause"), messageId: "msg-9" }))).toBe(
      "message-not-found",
    );
    expect(s.changes.commands).toEqual([]);
  });

  test("Target must be a change of the project", async () => {
    const s = await setup();
    s.changes.add({ id: "c9", projectId: P2, stage: "started", mainSession: "s9" });
    await s.user("pause it", "k1");
    for (const target of ["ref:change/c404@1", "ref:change/c9@1", "ref:shaping/sh1@1", "nope"]) {
      expect(code(await s.call("run_user_command", { ...cmd("pause"), target }))).toBe(
        "change-not-found",
      );
    }
    expect(s.changes.commands).toEqual([]);
  });

  test("An unknown action is invalid", async () => {
    const s = await setup();
    expect((await s.call("run_user_command", cmd("open"))).outcome).toBe("invalid");
  });
});
