import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { MAX_TEXT, validateOrchestratorPost, validateUserPost } from "../../src/domain/message.ts";

describe("user posts", () => {
  test("User message is stored with its chips", () => {
    const r = validateUserPost({ text: "please also cover @[per-ip-cap](ref:change/c1@5)" });
    expect(r.ok && r.value.references).toEqual([{ kind: "change", id: "c1", version: 5 }]);
    expect(r.ok && r.value.widgets).toEqual([]);
  });
  test("Invalid text is refused", () => {
    for (const text of ["   ", "x".repeat(MAX_TEXT + 1), 5, undefined]) {
      const r = validateUserPost({ text });
      expect(!r.ok && r.error.code).toBe("invalid-message");
    }
    expect(validateUserPost({ text: "x".repeat(MAX_TEXT) }).ok).toBe(true);
  });
  test("a user message has no widgets and a reply targets a message id", () => {
    expect(validateUserPost({ text: "a", widgets: ["ref:change/c1@1"] }).ok).toBe(false);
    expect(validateUserPost({ text: "a", replyTo: "oops" }).ok).toBe(false);
    const thread = { kind: "change", id: idOf("change", "c1") } as const;
    const r = validateUserPost({ text: "a", replyTo: "msg-2", thread });
    expect(r.ok && [r.value.replyTo, r.value.thread]).toEqual(["msg-2", thread]);
  });
});

describe("orchestrator posts", () => {
  test("widgets are parsed in order", () => {
    const r = validateOrchestratorPost({
      text: "a",
      widgets: ["ref:change/c1@1", "ref:request/r1@2"],
    });
    expect(r.ok && r.value.widgets).toEqual([
      { kind: "change", id: "c1", version: 1 },
      { kind: "request", id: "r1", version: 2 },
    ]);
  });
  test("a malformed widget names its position", () => {
    const r = validateOrchestratorPost({ text: "a", widgets: ["ref:change/c1@1", "chg:c1"] });
    expect(!r.ok && r.error.details).toEqual({ issue: "widgets.1" });
    const first = validateOrchestratorPost({ text: "a", widgets: ["chg:c1"] });
    expect(!first.ok && first.error.details).toEqual({ issue: "widgets.0" });
  });
  test("at most 20 widgets", () => {
    const widgets = Array.from({ length: 21 }, () => "ref:change/c1@1");
    expect(validateOrchestratorPost({ text: "a", widgets }).ok).toBe(false);
    expect(validateOrchestratorPost({ text: "a", widgets: widgets.slice(1) }).ok).toBe(true);
  });
});
