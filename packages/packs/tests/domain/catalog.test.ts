import { describe, expect, test } from "bun:test";
import { CHECK_CATALOG, checkAllowedIn } from "../../src/domain/catalog.ts";

describe("CHECK_CATALOG", () => {
  test("matches the platform design", () => {
    expect(CHECK_CATALOG).toEqual({
      "spec-format": ["specify"],
      "capabilities-match-diff": ["specify"],
      "product-impact": ["specify", "review"],
      "glossary-terms": ["specify", "review"],
      "behavior-change": ["specify", "review"],
      "units-format": ["plan"],
      coverage: ["plan"],
      "unit-classification": ["plan"],
      "verify-red-on-base": ["plan"],
      "size-limits": ["plan"],
      "review-clean": ["review"],
      "durable-docs": ["ship"],
    });
  });
  test("checkAllowedIn follows the catalog", () => {
    expect(checkAllowedIn("spec-format", "specify")).toBe(true);
    expect(checkAllowedIn("spec-format", "build")).toBe(false);
    expect(checkAllowedIn("glossary-terms", "review")).toBe(true);
  });
});
