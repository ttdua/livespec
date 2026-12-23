import { describe, expect, test } from "bun:test";
import vectors from "./scrub.vectors.json";
import { scrubText } from "../src/index.ts";
import { scrub, scrubLog } from "../src/scrub.ts";

describe("scrubText", () => {
  test("scrubText masks token formats", () => {
    const ghp = `ghp_${"a".repeat(36)}`;
    const out = scrubText(`${ghp} and Bearer abc.def`);
    expect(out).not.toContain(ghp);
    expect(out).not.toContain("abc.def");
    expect(scrubText("plain")).toBe("plain");
  });
});

describe("scrub vectors", () => {
  for (const v of vectors.vectors) {
    test(v.name, () => {
      const run = v.kind === "log" ? scrubLog : scrub;
      expect(run(v.input)).toEqual(v.expected);
    });
  }
});

describe("scrub", () => {
  test("does not mutate input", () => {
    const input = { request: { url: "/?q=S", cookies: { a: "b" } }, extra: { prompt: "p" } };
    const copy = structuredClone(input);
    scrub(input);
    expect(input).toEqual(copy);
  });

  test("handles circular references", () => {
    const input: Record<string, unknown> = { name: "a" };
    input.self = input;
    expect(scrub(input)).toEqual({ name: "a", self: "[Circular]" });
  });
});
