import { describe, expect, test } from "bun:test";
import { currentRouting, validateRecord, validateRouting } from "../../src/domain/routing.ts";

const rec = {
  projectId: "p1",
  messageId: "m1",
  routing: { decision: "reply" },
  reason: "because",
  evidence: ["quote"],
};

function code(raw: unknown): string | undefined {
  const r = validateRecord(raw);
  return r.ok ? undefined : r.error.code;
}

describe("validateRouting", () => {
  test("attach needs a change", () => {
    const r = validateRouting({ decision: "attach" });
    expect(!r.ok && r.error.code).toBe("invalid-routing");
  });
  test("attach keeps change and input", () => {
    const r = validateRouting({ decision: "attach", changeId: "c1", inputId: "i1" });
    expect<unknown>(r.ok && r.value).toEqual({ decision: "attach", changeId: "c1", inputId: "i1" });
  });
  test("attach refuses empty or non-string ids", () => {
    for (const bad of ["", 5, null, ["i1"]]) {
      expect(validateRouting({ decision: "attach", changeId: "c1", inputId: bad }).ok).toBe(false);
    }
    for (const bad of ["", 5, null, ["c1"]]) {
      expect(validateRouting({ decision: "attach", changeId: bad }).ok).toBe(false);
    }
  });
  test("reply drops change", () => {
    const r = validateRouting({ decision: "reply", changeId: "c1", inputId: "i1" });
    expect(r.ok && r.value).toEqual({ decision: "reply" });
    expect(r.ok && "changeId" in r.value).toBe(false);
    expect(r.ok && "inputId" in r.value).toBe(false);
  });
  test("unknown decision", () => {
    expect(validateRouting({ decision: "forward" }).ok).toBe(false);
    expect(validateRouting(null).ok).toBe(false);
  });
});

describe("validateRecord", () => {
  test("valid", () => expect(code(rec)).toBeUndefined());
  test("refusals", () => {
    expect(code({ ...rec, reason: "" })).toBe("invalid-routing");
    expect(code({ ...rec, evidence: [] })).toBe("invalid-routing");
    expect(code({ ...rec, evidence: [""] })).toBe("invalid-routing");
    expect(code({ ...rec, routing: { decision: "forward" } })).toBe("invalid-routing");
    expect(code({ ...rec, messageId: "" })).toBe("invalid-routing");
    expect(code({ ...rec, projectId: "" })).toBe("invalid-routing");
    expect(code({ ...rec, projectId: 5 })).toBe("invalid-routing");
    expect(code({ ...rec, projectId: ["p1"] })).toBe("invalid-routing");
    expect(code(null)).toBe("invalid-routing");
  });
});

describe("currentRouting", () => {
  const original = { decision: "reply" } as const;
  test("original without redirects", () => {
    expect(currentRouting({ routing: original, redirects: [] })).toEqual(original);
  });
  test("last redirect wins", () => {
    const redirects = [
      { decision: "command", at: new Date(1) },
      { decision: "shape", at: new Date(2) },
    ] as const;
    expect(currentRouting({ routing: original, redirects }).decision).toBe("shape");
  });
});
