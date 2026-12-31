import { describe, expect, test } from "bun:test";
import { domainError } from "@livespec/contracts";
import { CALLER, setup } from "./main-agent-setup.ts";

describe("Message tools of the main agent", () => {
  test("acknowledge_message answers the input and the message id", async () => {
    const s = setup();
    expect(await s.call("acknowledge_message", { line: "reading it" })).toEqual({
      outcome: "ok",
      data: { inputId: "in-1", messageId: "msg-1" },
    });
    expect(s.ports.calls.acks).toEqual([{ by: CALLER, line: "reading it" }]);
  });

  test("hand_back_message hands the message back with its reason", async () => {
    const s = setup();
    const args = { message: "msg-4", reason: "needs a new change" };
    expect(await s.call("hand_back_message", args)).toEqual({ outcome: "ok", data: {} });
    expect(s.ports.calls.handBacks).toEqual([{ by: CALLER, ...args }]);
  });

  test("report_progress records the text with each mark", async () => {
    const s = setup();
    for (const mark of ["progress", "ready", "blocked"]) {
      expect(await s.call("report_progress", { text: "step", mark })).toEqual({
        outcome: "ok",
        data: {},
      });
    }
    expect(s.ports.calls.progress.map((p) => p.mark)).toEqual(["progress", "ready", "blocked"]);
    expect(s.ports.calls.progress[0]).toEqual({ by: CALLER, text: "step", mark: "progress" });
  });

  test("arguments over their limits are invalid", async () => {
    const s = setup();
    const cases: [string, Record<string, unknown>][] = [
      ["acknowledge_message", { line: "" }],
      ["acknowledge_message", { line: "x".repeat(201) }],
      ["acknowledge_message", { line: "a\nb" }],
      ["hand_back_message", { message: "", reason: "r" }],
      ["hand_back_message", { message: "m", reason: "" }],
      ["hand_back_message", { message: "m", reason: "x".repeat(501) }],
      ["hand_back_message", { message: "m", reason: "a\nb" }],
      ["report_progress", { text: "", mark: "ready" }],
      ["report_progress", { text: "x".repeat(201), mark: "ready" }],
      ["report_progress", { text: "a\nb", mark: "ready" }],
      ["report_progress", { text: "t", mark: "done" }],
      ["report_progress", { text: "t" }],
    ];
    for (const [name, args] of cases) {
      expect({ name, args, outcome: (await s.call(name, args)).outcome }).toEqual({
        name,
        args,
        outcome: "invalid",
      });
    }
    expect(s.writes()).toBe(0);
  });

  test("a port refusal fails with its code", async () => {
    const s = setup();
    s.ports.refuseNext("handBack", domainError("not-attached", "the message is not attached"));
    expect(await s.call("hand_back_message", { message: "m", reason: "r" })).toEqual({
      outcome: "failed",
      code: "not-attached",
      message: "the message is not attached",
    });
  });
});
