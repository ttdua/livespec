import { describe, expect, test } from "bun:test";
import { cutText } from "../../src/index.ts";

describe("cutText", () => {
  test("keeps a text at the bound", () => {
    expect(cutText("abc", 3)).toBe("abc");
  });

  test("cuts a longer text and marks the cut", () => {
    expect(cutText("abcd", 3)).toBe("ab…");
  });

  test("does not split a surrogate pair", () => {
    expect(cutText("a😀b", 3)).toBe("a…");
  });
});
