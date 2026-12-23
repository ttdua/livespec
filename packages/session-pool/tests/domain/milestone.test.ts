import { describe, expect, test } from "bun:test";
import { SESSION_ROLES } from "@livespec/contracts";
import { milestoneEligible } from "../../src/domain/milestone.ts";

describe("milestoneEligible", () => {
  test("main and shaping on an unflagged model are eligible", () => {
    expect(milestoneEligible({ role: "main", breaksCache: false })).toBe(true);
    expect(milestoneEligible({ role: "shaping", breaksCache: false })).toBe(true);
  });
  test("a flagged model is never eligible", () => {
    expect(milestoneEligible({ role: "main", breaksCache: true })).toBe(false);
  });
  test("subagent roles are never eligible", () => {
    for (const role of SESSION_ROLES.filter((r) => r !== "main" && r !== "shaping")) {
      expect(milestoneEligible({ role, breaksCache: false })).toBe(false);
    }
  });
});
