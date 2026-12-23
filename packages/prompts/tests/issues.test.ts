import { describe, expect, test } from "bun:test";
import {
  isAbsolutePath,
  isPackRepo,
  isPhaseKind,
  isSessionRole,
  isSingleLine,
  issueCollector,
} from "../src/issues";

describe("issue collector", () => {
  test("two failed checks return invalid-prompt-request with both issues in order", () => {
    const c = issueCollector();
    c.check(false, "role", "role must be a session role");
    c.check(true, "phase.kind", "ignored");
    c.check(false, "packRepo", "packRepo must be owner/repo");
    const result = c.finish("value");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("invalid-prompt-request");
    expect(result.error.details.issues).toEqual([
      { path: "role", message: "role must be a session role" },
      { path: "packRepo", message: "packRepo must be owner/repo" },
    ]);
  });

  test("no failed checks return the value", () => {
    const c = issueCollector();
    c.check(true, "role", "unused");
    expect(c.finish(42)).toEqual({ ok: true, value: 42 });
  });
});

describe("predicates", () => {
  test("isPackRepo accepts owner/repo only", () => {
    expect(isPackRepo("addyosmani/agent-skills")).toBe(true);
    expect(isPackRepo("agent-skills")).toBe(false);
  });

  test("isAbsolutePath checks only the leading slash", () => {
    expect(isAbsolutePath("/a b/ü")).toBe(true);
    expect(isAbsolutePath("rel/x")).toBe(false);
  });

  test("isSessionRole accepts the seven session roles only", () => {
    expect(isSessionRole("main")).toBe(true);
    expect(isSessionRole("reviewer")).toBe(true);
    expect(isSessionRole("Main")).toBe(false);
    expect(isSessionRole("pack")).toBe(false);
  });

  test("isPhaseKind accepts the five phase kinds only", () => {
    expect(isPhaseKind("build")).toBe(true);
    expect(isPhaseKind("define")).toBe(false);
    expect(isPhaseKind("")).toBe(false);
  });

  test("isSingleLine rejects line breaks", () => {
    expect(isSingleLine("one line")).toBe(true);
    expect(isSingleLine("two\nlines")).toBe(false);
  });
});
