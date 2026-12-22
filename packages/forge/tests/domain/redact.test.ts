import { describe, expect, test } from "bun:test";
import { redactTokens } from "../../src/domain/redact.ts";

describe("redactTokens", () => {
  test("replaces each token", () => {
    expect(redactTokens("a tok1 b tok2 tok1", ["tok1", "tok2"])).toBe("a *** b *** ***");
  });
  test("removes a token containing another whole", () => {
    expect(redactTokens("x abcdef y", ["abc", "abcdef"])).toBe("x *** y");
  });
  test("ignores empty tokens", () => {
    expect(redactTokens("hello", ["", ""])).toBe("hello");
  });
});
