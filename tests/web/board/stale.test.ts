import { describe, expect, test } from "bun:test";
import { isStale } from "../../../apps/web/src/lib/features/board/domain/stale.ts";

describe("isStale", () => {
  test("a board older than the token is stale", () => {
    expect(isStale("e.10", "e.11")).toBe(true);
  });

  test("a board at the token is not stale", () => {
    expect(isStale("e.11", "e.11")).toBe(false);
  });

  test("a board newer than the token is not stale", () => {
    expect(isStale("e.11", "e.10")).toBe(false);
  });

  test("counts compare as numbers, not as text", () => {
    expect(isStale("e.9", "e.10")).toBe(true);
    expect(isStale("e.10", "e.9")).toBe(false);
  });

  test("a board from another epoch is stale, whatever its count", () => {
    expect(isStale("a.5", "b.1")).toBe(true);
    expect(isStale("a.1", "b.1")).toBe(true);
    expect(isStale("a.1", "b.5")).toBe(true);
  });
});
