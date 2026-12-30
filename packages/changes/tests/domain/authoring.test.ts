import { describe, expect, test } from "bun:test";
import { decideAuthoring } from "../../src/domain/authoring.ts";
import type { Change } from "../../src/domain/change.ts";
import { closedAbandoned, notStarted, startedAt } from "./testkit.ts";

const code = (change: Change, approved: boolean) => {
  const decision = decideAuthoring(change, approved);
  return decision.ok ? "allowed" : decision.error.code;
};

describe("Authoring a spec", () => {
  test("Refusals are checked in order", () => {
    const pausedInPlan = startedAt("plan", { state: { paused: true } });
    expect(code(notStarted(), true)).toBe("not-started");
    expect(code(closedAbandoned(), true)).toBe("change-closed");
    expect(code(pausedInPlan, true)).toBe("change-paused");
    expect(code(startedAt("plan"), true)).toBe("not-in-specify-phase");
    expect(code(startedAt("define"), true)).toBe("gate-approved");
  });

  test("A running change in a specify phase with an unapproved gate may be written", () => {
    expect(code(startedAt("define"), false)).toBe("allowed");
  });
});
