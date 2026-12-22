import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { validateBinding, type SessionBinding } from "../../src/domain/binding.ts";

const binding = (over: Partial<SessionBinding> = {}): SessionBinding => ({
  sessionId: idOf("session", "s1"),
  projectId: idOf("project", "p1"),
  subject: { kind: "change", id: idOf("change", "c1") },
  role: "main",
  taskId: "t1",
  ...over,
});

const code = (b: SessionBinding) => {
  const r = validateBinding(b);
  return r.ok ? "ok" : r.error.code;
};

describe("validateBinding", () => {
  test("accepts main and shaping bindings", () => {
    expect(code(binding())).toBe("ok");
    expect(
      code(binding({ role: "shaping", subject: { kind: "shaping", id: idOf("shaping", "sh1") } })),
    ).toBe("ok");
  });
  test("refuses orchestrator", () => {
    expect(code(binding({ role: "orchestrator" }))).toBe("invalid-binding");
  });
  test("Worker binding with a project subject is refused", () => {
    expect(code(binding({ subject: { kind: "project", id: idOf("project", "p1") } }))).toBe(
      "invalid-binding",
    );
  });
  test("refuses empty and over-long task ids", () => {
    expect(code(binding({ taskId: "" }))).toBe("invalid-binding");
    expect(code(binding({ taskId: "x".repeat(201) }))).toBe("invalid-binding");
    expect(code(binding({ taskId: "x".repeat(200) }))).toBe("ok");
  });
});
