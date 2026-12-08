import { describe, expect, test } from "bun:test";
import vectors from "./scrub.vectors.json";
import { scrub, scrubLog } from "./scrub.ts";

type Vector = { name: string; kind: "event" | "log"; input: unknown; expected: unknown };

describe("scrub vectors", () => {
  for (const v of vectors.vectors as Vector[]) {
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
