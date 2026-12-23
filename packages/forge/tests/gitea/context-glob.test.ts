import { describe, expect, test } from "bun:test";
import { contextMatcher } from "../../src/gitea/context-glob.ts";

const matches = (pattern: string, ...names: string[]) => names.map(contextMatcher(pattern));

describe("contextMatcher", () => {
  test("a star crosses slashes and the whole name has to match", () => {
    expect(matches("ci / *", "ci / go (linux/amd64)", "docs / build", "x ci / go")).toEqual([
      true,
      false,
      false,
    ]);
    expect(matches("ci", "ci", "ci / go")).toEqual([true, false]);
  });

  test("a question mark is one character", () => {
    expect(matches("go?", "go1", "go", "go12")).toEqual([true, false, false]);
  });

  test("alternatives and classes", () => {
    expect(matches("{lint,test}", "lint", "test", "build")).toEqual([true, true, false]);
    expect(matches("ci-{go*,ts}", "ci-go (1)", "ci-ts", "ci-rs")).toEqual([true, true, false]);
    expect(matches("job-[a-c]", "job-b", "job-d")).toEqual([true, false]);
    expect(matches("job-[!a]", "job-b", "job-a")).toEqual([true, false]);
    expect(matches("job-[^$]", "job-^", "job-$", "job-x")).toEqual([true, true, false]);
  });

  test("an escaped star is a literal star", () => {
    expect(matches("a\\*", "a*", "ab")).toEqual([true, false]);
  });

  test("dots, parentheses, braces out of place and commas are literal", () => {
    expect(matches("a.(b)", "a.(b)", "axb", "a.b")).toEqual([true, false, false]);
    expect(matches("x+|y", "x+|y", "xx", "y")).toEqual([true, false, false]);
    expect(matches("a,b}", "a,b}", "a")).toEqual([true, false]);
  });

  test("a pattern that would backtrack is answered", () => {
    const run = "a".repeat(3000);
    for (const pattern of [`${"*a".repeat(8)}*b`, `${"{a,a}".repeat(30)}*b`]) {
      expect(matches(pattern, run, `${run}b`)).toEqual([false, true]);
    }
  });

  test("nested and empty alternatives", () => {
    expect(matches("{a{b,c},d}e", "abe", "ace", "de", "ae")).toEqual([true, true, true, false]);
    expect(matches("x{,y}", "x", "xy", "xz")).toEqual([true, true, false]);
  });

  test("an unreadable pattern matches only the equal name", () => {
    for (const pattern of ["[a", "{a", "[]", "[c-a]", "a\\"]) {
      expect(matches(pattern, pattern, "a")).toEqual([true, false]);
    }
  });
});
