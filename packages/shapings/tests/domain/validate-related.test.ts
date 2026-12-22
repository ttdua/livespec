import { describe, expect, test } from "bun:test";
import { validateRelated } from "../../src/domain/validate-related.ts";

const good = { number: 9, title: "t", state: "open", reason: "same endpoint" };
const paths = (raw: unknown) => {
  const r = validateRelated(raw);
  return r.ok ? [] : r.error.details.issues.map((i) => i.path);
};

describe("validateRelated", () => {
  test("a valid list", () => {
    expect(validateRelated([good]).ok).toBe(true);
  });
  test("every problem has a dotted path", () => {
    expect(paths([good, { ...good, reason: " ", state: "x" }])).toEqual([
      "issues.1.reason",
      "issues.1.state",
    ]);
  });
  test("an empty list is refused", () => {
    expect(paths([])).toEqual(["issues"]);
  });
});
