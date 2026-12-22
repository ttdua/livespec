import { describe, expect, test } from "bun:test";
import { validateNewInput } from "../../src/domain/validate-input.ts";

const valid = {
  projectId: "p1",
  sessionId: "s1",
  class: "instruction",
  text: "do it",
  idempotencyKey: "k1",
};

function code(raw: unknown): string | undefined {
  const r = validateNewInput(raw);
  return r.ok ? undefined : r.error.code;
}

describe("validateNewInput", () => {
  test("valid instruction passes", () => {
    const r = validateNewInput(valid);
    expect<unknown>(r.ok && r.value).toEqual(valid);
  });
  test("unknown class", () => {
    expect(code({ ...valid, class: "chat" })).toBe("invalid-input");
  });
  test("bad keys", () => {
    for (const k of ["", "k".repeat(201), "a\nb"]) {
      expect(code({ ...valid, idempotencyKey: k })).toBe("invalid-input");
    }
  });
  test("200-char key passes", () => {
    expect(code({ ...valid, idempotencyKey: "k".repeat(200) })).toBeUndefined();
  });
  test("blank text", () => {
    expect(code({ ...valid, text: "   " })).toBe("invalid-input");
  });
  test("non-object", () => {
    expect(code(null)).toBe("invalid-input");
    expect(code("x")).toBe("invalid-input");
  });
  test("non-string ids are refused, not stringified", () => {
    expect(code({ ...valid, projectId: 5 })).toBe("invalid-input");
    expect(code({ ...valid, projectId: ["p1"] })).toBe("invalid-input");
    expect(code({ ...valid, sessionId: null })).toBe("invalid-input");
    expect(code({ ...valid, sessionId: undefined })).toBe("invalid-input");
  });
  test("invalid ids", () => {
    expect(code({ ...valid, projectId: "" })).toBe("invalid-input");
    expect(code({ ...valid, sessionId: "a b" })).toBe("invalid-input");
  });
});
