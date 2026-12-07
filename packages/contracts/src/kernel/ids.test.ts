import { describe, expect, test } from "bun:test";
import { idOf, parseId, type ChangeId, type UnitId } from "./ids.ts";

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
