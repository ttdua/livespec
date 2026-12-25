import { describe, expect, test } from "bun:test";
import { isStale, showsStale } from "../../../apps/web/src/lib/features/dialogs/domain.ts";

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

describe("showsStale", () => {
  const base = { rendered: "a", latest: "b", covered: false, shown: false };

  test("differing items show the banner", () => {
    expect(showsStale(base)).toBe(true);
  });

  test("a change of the panel part alone does not", () => {
    expect(showsStale({ ...base, rendered: "a#1", latest: "a#2" })).toBe(false);
  });

  test("a change is not judged while an own command runs", () => {
    expect(showsStale({ ...base, covered: true })).toBe(false);
  });

  test("a shown banner stays during an own command", () => {
    expect(showsStale({ ...base, covered: true, shown: true })).toBe(true);
    expect(showsStale({ ...base, rendered: "b", covered: true, shown: true })).toBe(false);
  });

  test("a vanished item is stale, an unknown latest is not", () => {
    expect(showsStale({ ...base, latest: null })).toBe(true);
    expect(showsStale({ ...base, latest: undefined })).toBe(false);
  });
});
