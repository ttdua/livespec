import { expect, test } from "bun:test";
import { createKnownTokens } from "../../src/domain/known-tokens.ts";

test("add, list, clear; empty ignored", () => {
  const k = createKnownTokens();
  k.add("a");
  k.add("");
  k.add("a");
  k.add("b");
  expect(k.list()).toEqual(["a", "b"]);
  k.clear();
  expect(k.list()).toEqual([]);
});
