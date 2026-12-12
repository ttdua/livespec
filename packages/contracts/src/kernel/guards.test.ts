import { describe, expect, test } from "bun:test";
import { isRecord } from "./guards.ts";

describe("isRecord", () => {
  test("accepts plain objects only", () => {
    expect(isRecord({ a: 1 })).toBe(true);
    expect(isRecord(null)).toBe(false);
    expect(isRecord([1])).toBe(false);
    expect(isRecord("x")).toBe(false);
  });
});
