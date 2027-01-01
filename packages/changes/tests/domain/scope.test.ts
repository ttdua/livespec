import { describe, expect, test } from "bun:test";
import type { RequestClass, ScopeOutcome, ScopeState } from "../../src/domain/change.ts";
import { decideNextPhase } from "../../src/domain/phase-moves.ts";
import { decideReturn } from "../../src/domain/return.ts";
import { decideScope, scopeState } from "../../src/domain/scope.ts";
import { FLOW, closedMerged, facts, notStarted, startedAt } from "./testkit.ts";

const classes: RequestClass[] = ["defect", "clarification", "correction", "enhancement"];
const TABLE: readonly (readonly [ScopeState, ScopeOutcome[]])[] = [
  ["before-define-approved", ["amend", "amend", "amend", "amend"]],
  ["define-approved", ["amend", "amend", "amend-back-to-define", "new-change"]],
  ["plan-approved", ["amend", "amend", "ask", "new-change"]],
  ["closed", ["new-change", "new-change", "new-change", "new-change"]],
];

describe("decideScope", () => {
  for (const [state, expected] of TABLE) {
    test(state, () => {
      expect(classes.map((c) => decideScope(state, c))).toEqual(expected);
    });
  }
});

describe("scopeState", () => {
  test("not started and closed", () => {
    expect(scopeState(notStarted(), FLOW)).toBe("before-define-approved");
    expect(scopeState(closedMerged(), FLOW)).toBe("closed");
  });

  test("follows the phases left and the returns", () => {
    const opts = {
      hasDelta: false,
      gateApproved: false,
      escalated: false,
      planGate: "on-escalation",
      dependencyBlock: "build",
      unmerged: [],
      checkIssues: [],
      waitRecorded: false,
      isPlanRevised: false,
    } as const;
    const next = (c: ReturnType<typeof startedAt>) => {
      const r = decideNextPhase(c, FLOW, opts, facts());
      if (!r.ok || r.value.kind !== "moved") throw new Error("move expected");
      return r.value.change;
    };
    const back = (c: ReturnType<typeof startedAt>, phaseId: string) => {
      const r = decideReturn(c, FLOW, { phaseId, reason: "r", stuckAlreadyRaised: false }, facts());
      if (!r.ok || r.value.kind !== "moved") throw new Error("move expected");
      return r.value.change;
    };
    const define = startedAt("define");
    expect(scopeState(define, FLOW)).toBe("before-define-approved");
    const plan = next(define);
    expect(scopeState(plan, FLOW)).toBe("define-approved");
    const build = next(plan);
    expect(scopeState(build, FLOW)).toBe("plan-approved");
    const backToPlan = back(build, "plan");
    expect(scopeState(backToPlan, FLOW)).toBe("define-approved");
    expect(scopeState(back(backToPlan, "define"), FLOW)).toBe("before-define-approved");
  });

  test("without a flow it uses the phase kind", () => {
    expect(scopeState(startedAt("define"))).toBe("before-define-approved");
    expect(scopeState(startedAt("plan"))).toBe("define-approved");
    expect(scopeState(startedAt("review"))).toBe("plan-approved");
  });
});
