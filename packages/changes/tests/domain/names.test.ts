import { describe, expect, test } from "bun:test";
import { allocateName } from "../../src/domain/names.ts";

describe("allocateName", () => {
  test("a free base is returned as is", () => {
    expect(allocateName("add-login", new Set())).toBe("add-login");
  });
  test("takes the next free suffix", () => {
    expect(allocateName("add-login", new Set(["add-login", "add-login-2"]))).toBe("add-login-3");
  });
  test("a 41-character taken base is cut to fit -2", () => {
    const base = `${"a".repeat(20)}-${"b".repeat(20)}`;
    expect(base).toHaveLength(41);
    const name = allocateName(base, new Set([base]));
    expect(name.endsWith("-2")).toBe(true);
    expect(name.length).toBeLessThanOrEqual(41);
    expect(name).not.toContain("--");
  });
  test("the cut drops a trailing dash", () => {
    const base = `${"a".repeat(38)}-bc`;
    const name = allocateName(base, new Set([base]));
    expect(name).toBe(`${"a".repeat(38)}-2`);
  });
  test("the base is cut again where the suffix grows to -10", () => {
    const base = "a".repeat(40);
    const taken = new Set([base, ...[2, 3, 4, 5, 6, 7, 8, 9].map((n) => `${"a".repeat(39)}-${n}`)]);
    const name = allocateName(base, taken);
    expect(name).toBe(`${"a".repeat(38)}-10`);
    expect(name.length).toBeLessThanOrEqual(41);
  });
});
