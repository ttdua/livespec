import { describe, expect, test } from "bun:test";
import { parseQuery } from "../../src/domain/query.ts";

describe("parseQuery", () => {
  test("kind prefix", () => {
    expect(parseQuery("req:rate limit")).toEqual({
      kind: "requirement",
      term: "rate limit",
      words: ["rate", "limit"],
    });
  });
  test("unknown prefix stays in the term", () => {
    const q = parseQuery("todo: clean");
    expect(q.kind).toBeUndefined();
    expect(q.term).toBe("todo: clean");
  });
  test("empty term", () => {
    expect(parseQuery("chg:")).toEqual({ kind: "change", term: "", words: [] });
  });
});
