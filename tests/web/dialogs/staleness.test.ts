import { describe, expect, test } from "bun:test";
import { isStale } from "../../../apps/web/src/lib/features/dialogs/domain.ts";

describe("isStale", () => {
  test("differing versions are stale", () => {
    expect(isStale("1", "2")).toBe(true);
  });

  test("equal versions are fresh", () => {
    expect(isStale("1", "1")).toBe(false);
  });

  test("a vanished item is stale", () => {
    expect(isStale("1", null)).toBe(true);
  });

  test("unknown rendered or latest is fresh", () => {
    expect(isStale(undefined, "1")).toBe(false);
    expect(isStale("1", undefined)).toBe(false);
  });
});
