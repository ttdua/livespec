import { describe, expect, test } from "bun:test";
import { turnReason } from "../../src/domain/stop-reason.ts";

describe("turnReason", () => {
  test("end_turn completes", () => {
    expect(turnReason("end_turn")).toEqual({ reason: "completed" });
  });
  test("max_tokens completes with a warning naming the stop reason", () => {
    const r = turnReason("max_tokens");
    expect(r.reason).toBe("completed");
    expect(r.warning).toContain("max_tokens");
    expect(turnReason("max_turn_requests").warning).toContain("max_turn_requests");
  });
  test("cancelled is interrupted", () => {
    expect(turnReason("cancelled")).toEqual({ reason: "interrupted" });
  });
  test("refusal and unknown reasons fail", () => {
    expect(turnReason("refusal")).toEqual({ reason: "failed" });
    expect(turnReason("whatever")).toEqual({ reason: "failed" });
  });
});
