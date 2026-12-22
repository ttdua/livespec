import { describe, expect, test } from "bun:test";
import { redactAndTail } from "../../../src/ports/verify/port.ts";

const bytes = (s: string) => new TextEncoder().encode(s).length;

describe("redactAndTail", () => {
  test("replaces secrets", () => {
    expect(redactAndTail("a SECRET b", ["SECRET"])).toBe("a [redacted] b");
  });

  test("ignores empty secrets", () => {
    expect(redactAndTail("abc", [""])).toBe("abc");
  });

  test("redacts a secret straddling the truncation boundary", () => {
    const secret = "TOPSECRET";
    const output = "x".repeat(808 - 4) + secret + "y".repeat(9000 - 808 - 5);
    expect(output.length).toBe(9000);
    const tail = redactAndTail(output, [secret]);
    expect(tail).not.toContain("SECRET");
    expect(tail).not.toContain("TOP");
    expect(bytes(tail)).toBeLessThanOrEqual(8192);
  });

  test("keeps at most 8192 bytes ending with the last line", () => {
    const output = "x".repeat(20000 - 5) + "\nLAST";
    const tail = redactAndTail(output, []);
    expect(bytes(tail)).toBeLessThanOrEqual(8192);
    expect(tail.endsWith("LAST")).toBe(true);
  });

  test("cuts on a character boundary", () => {
    const tail = redactAndTail("€".repeat(5000), []);
    expect(bytes(tail)).toBeLessThanOrEqual(8192);
    expect(tail).not.toContain("\uFFFD");
    expect(tail).toBe("€".repeat(tail.length));
  });

  test("redacts longest overlapping secret first", () => {
    expect(redactAndTail("abcdef", ["abc", "abcdef"])).toBe("[redacted]");
  });
});
