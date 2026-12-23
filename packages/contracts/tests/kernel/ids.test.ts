import { describe, expect, test } from "bun:test";
import {
  idOf,
  parseId,
  type ChangeId,
  type FindingId,
  type ReviewId,
  type UnitId,
} from "../../src/kernel/ids.ts";

describe("parseId", () => {
  test("brands a valid id", () => {
    const r = parseId("change", "chg-42");
    expect(r.ok).toBe(true);
    if (r.ok) expect(String(r.value)).toBe("chg-42");
  });

  test.each(["", "a b", "a\u0007b", "x".repeat(201)])("rejects %j", (raw) => {
    const r = parseId("change", raw);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe("invalid-id");
  });

  test("brands review and finding ids", () => {
    const review = parseId("review", "review-1");
    const finding = parseId("finding", "finding-1");
    expect(review.ok).toBe(true);
    expect(finding.ok).toBe(true);
    if (review.ok && finding.ok) {
      // Type-level: each parsed value is assignable to its own brand.
      const reviewId: ReviewId = review.value;
      const findingId: FindingId = finding.value;
      expect([String(reviewId), String(findingId)]).toEqual(["review-1", "finding-1"]);
    }
  });

  test("accepts 200 characters", () => {
    expect(parseId("change", "x".repeat(200)).ok).toBe(true);
  });
});

describe("idOf", () => {
  test("returns the id", () => {
    expect(String(idOf("unit", "u-1"))).toBe("u-1");
  });

  test("throws on an invalid id", () => {
    expect(() => idOf("unit", "")).toThrow();
  });
});

test("kinds do not mix", () => {
  const unit: UnitId = idOf("unit", "u-1");
  // @ts-expect-error a unit id is not a change id
  const change: ChangeId = unit;
  expect(String(change)).toBe("u-1");
});
