import { describe, expect, test } from "bun:test";
import { numberAt } from "./helpers.ts";

describe("numberAt", () => {
  test("returns a numeric field", () => {
    expect(numberAt({ timestamp: 42 }, "timestamp")).toBe(42);
  });

  test("rejects null, which Number() would coerce to 0", () => {
    expect(() => numberAt({ timestamp: null }, "timestamp")).toThrow(
      "expected a numeric timestamp",
    );
  });

  test("rejects an empty string, which Number() would coerce to 0", () => {
    expect(() => numberAt({ timestamp: "" }, "timestamp")).toThrow("expected a numeric timestamp");
  });

  test("rejects a numeric string instead of coercing it", () => {
    expect(() => numberAt({ timestamp: "42" }, "timestamp")).toThrow(
      "expected a numeric timestamp",
    );
  });
});
