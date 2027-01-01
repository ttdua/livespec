import { describe, expect, test } from "bun:test";
import { isRecord } from "@livespec/contracts";
import type { ExitIssue } from "../../src/domain/change.ts";
import { exitIssues, type ExitFacts } from "../../src/domain/exit-issues.ts";
import { decideMerge, decideNextPhase, type MoveDecision } from "../../src/domain/phase-moves.ts";
import { FLOW, cid, closedMerged, facts, notStarted, startedAt, types } from "./testkit.ts";

const OK: ExitFacts = {
  hasDelta: true,
  gateApproved: true,
  escalated: false,
  planGate: "on-escalation",
  dependencyBlock: "build",
  unmerged: [],
  checkIssues: [],
  waitRecorded: false,
  isPlanRevised: false,
};
const finding: ExitIssue = {
  source: "review-findings",
  code: "open-finding",
  message: "f",
  subject: "F1",
};

function moved(r: ReturnType<typeof decideNextPhase>) {
  if (!r.ok || r.value.kind !== "moved") throw new Error("expected a move");
  return r.value;
}
function refused(
  r: ReturnType<typeof decideNextPhase>,
): Extract<MoveDecision, { kind: "refused" }> {
  if (!r.ok || r.value.kind !== "refused") throw new Error("expected a refusal");
  return r.value;
}
const issuesOf = (m: Extract<MoveDecision, { kind: "refused" }>): readonly ExitIssue[] => {
  const issues = m.error.details?.issues;
  if (!Array.isArray(issues)) throw new Error("expected issues to be a list");
  return issues.filter(
    (i: unknown): i is ExitIssue =>
      isRecord(i) &&
      typeof i.source === "string" &&
      typeof i.code === "string" &&
      typeof i.message === "string",
  );
};
const code = (r: ReturnType<typeof decideNextPhase>) => (r.ok ? "ok" : r.error.code);

describe("decideNextPhase", () => {
  test("moves exactly one phase with iteration numbering", () => {
    const m = moved(decideNextPhase(startedAt("plan"), FLOW, OK, facts()));
    expect(m.change.state).toMatchObject({
      phase: { phaseId: "build", kind: "build", iteration: 1 },
      leftPlan: true,
    });
    expect(m.steps).toEqual([
      expect.objectContaining({ kind: "phase-entered", phaseId: "build", iteration: 1 }),
    ]);
    expect(types(m.events)).toEqual(["change.phase-entered"]);
  });

  test("a plan revised since the facts were read fails a plan phase only", () => {
    const revised = { ...OK, isPlanRevised: true };
    const at = (phaseId: string) => decideNextPhase(startedAt(phaseId), FLOW, revised, facts());
    expect(issuesOf(refused(at("plan")))).toEqual([
      { source: "units", code: "plan-changed", message: expect.any(String) },
    ]);
    expect(moved(at("build")).change.state).toMatchObject({ phase: { phaseId: "review" } });
  });

  test("a phase entered again gets the next iteration", () => {
    const c = startedAt("review", { iterations: { define: 2, plan: 1, build: 1, review: 1 } });
    const m = moved(
      decideNextPhase(
        startedAt("define", { iterations: { define: 2, plan: 1 } }),
        FLOW,
        OK,
        facts(),
      ),
    );
    expect(m.change.state).toMatchObject({ phase: { phaseId: "plan", iteration: 2 } });
    expect(c.version).toBe(1);
  });

  test("state refusals", () => {
    expect(code(decideNextPhase(notStarted(), FLOW, OK, facts()))).toBe("not-started");
    expect(code(decideNextPhase(closedMerged(), FLOW, OK, facts()))).toBe("change-closed");
    expect(
      code(decideNextPhase(startedAt("build", { state: { paused: true } }), FLOW, OK, facts())),
    ).toBe("change-paused");
    expect(code(decideNextPhase(startedAt("ship"), FLOW, OK, facts()))).toBe("last-phase");
  });

  test("no delta in specify skips the gate but keeps check issues", () => {
    const noDelta = { ...OK, hasDelta: false, gateApproved: false };
    expect(decideNextPhase(startedAt("define"), FLOW, noDelta, facts()).ok).toBe(true);
    const r = refused(
      decideNextPhase(startedAt("define"), FLOW, { ...noDelta, checkIssues: [finding] }, facts()),
    );
    expect(issuesOf(r)).toEqual([finding]);
  });

  test("a delta with an unapproved human gate lists the gate", () => {
    const r = refused(
      decideNextPhase(startedAt("define"), FLOW, { ...OK, gateApproved: false }, facts()),
    );
    expect(issuesOf(r)).toEqual([expect.objectContaining({ source: "gate", subject: "define" })]);
    expect(r.steps).toEqual([]);
    expect(r.events).toEqual([]);
  });

  test("escalating gate follows planGate and escalation", () => {
    const base = { ...OK, gateApproved: false };
    expect(decideNextPhase(startedAt("plan"), FLOW, base, facts()).ok).toBe(true);
    expect(
      refused(decideNextPhase(startedAt("plan"), FLOW, { ...base, planGate: "always" }, facts()))
        .error.code,
    ).toBe("phase-incomplete");
    expect(
      refused(decideNextPhase(startedAt("plan"), FLOW, { ...base, escalated: true }, facts())).error
        .code,
    ).toBe("phase-incomplete");
  });

  test("self gate is never required", () => {
    expect(
      decideNextPhase(startedAt("build"), FLOW, { ...OK, gateApproved: false }, facts()).ok,
    ).toBe(true);
  });

  test("lists gate, findings and dependency issues together", () => {
    const f = {
      ...OK,
      gateApproved: false,
      checkIssues: [finding],
      unmerged: [cid("d1")],
      dependencyBlock: "start" as const,
    };
    const r = refused(decideNextPhase(startedAt("define"), FLOW, f, facts()));
    expect(issuesOf(r).map((i) => i.source)).toEqual(["gate", "review-findings", "dependency"]);
    expect(r.steps).toEqual([
      expect.objectContaining({ kind: "dependency-wait", phaseId: "define", iteration: 1 }),
    ]);
    expect(r.events[0]).toMatchObject({
      type: "change.step-recorded",
      payload: { step: "dependency-wait" },
    });
  });

  test("dependency wait is recorded once per phase iteration", () => {
    const f = { ...OK, unmerged: [cid("d1")], waitRecorded: true };
    const r = refused(decideNextPhase(startedAt("plan"), FLOW, f, facts()));
    expect(issuesOf(r)).toEqual([expect.objectContaining({ source: "dependency", subject: "d1" })]);
    expect(r.steps).toEqual([]);
  });

  test("build rule: only moves into or after the first build phase", () => {
    const f = { ...OK, unmerged: [cid("d1")] };
    expect(decideNextPhase(startedAt("define"), FLOW, f, facts()).ok).toBe(true);
    expect(refused(decideNextPhase(startedAt("plan"), FLOW, f, facts())).error.code).toBe(
      "phase-incomplete",
    );
    expect(refused(decideNextPhase(startedAt("build"), FLOW, f, facts())).error.code).toBe(
      "phase-incomplete",
    );
  });

  test("start rule: every move", () => {
    const f = { ...OK, unmerged: [cid("d1")], dependencyBlock: "start" as const };
    expect(refused(decideNextPhase(startedAt("define"), FLOW, f, facts())).error.code).toBe(
      "phase-incomplete",
    );
  });
});

describe("exitIssues", () => {
  test("collects every source", () => {
    const issues = exitIssues(startedAt("plan"), FLOW, {
      ...OK,
      gateApproved: false,
      planGate: "always",
      checkIssues: [finding],
      unmerged: [cid("d1"), cid("d2")],
    });
    expect(issues.map((i) => `${i.source}:${i.subject}`)).toEqual([
      "gate:plan",
      "review-findings:F1",
      "dependency:d1",
      "dependency:d2",
    ]);
  });
});

describe("decideMerge", () => {
  test("needs the ship kind", () => {
    const r = decideMerge(startedAt("build"), FLOW, OK, "abc", facts());
    expect(code(r)).toBe("not-in-ship-phase");
    expect(code(decideMerge(notStarted(), FLOW, OK, "abc", facts()))).toBe("not-in-ship-phase");
    expect(code(decideMerge(closedMerged(), FLOW, OK, "abc", facts()))).toBe("not-in-ship-phase");
  });

  test("lists ship exit issues", () => {
    const r = refused(
      decideMerge(startedAt("ship"), FLOW, { ...OK, gateApproved: false }, "abc", facts()),
    );
    expect(issuesOf(r)).toEqual([expect.objectContaining({ source: "gate", subject: "ship" })]);
  });

  test("closes as merged", () => {
    const m = moved(decideMerge(startedAt("ship"), FLOW, OK, "abc", facts()));
    expect(m.change.state).toMatchObject({
      stage: "closed",
      outcome: { kind: "merged", sha: "abc" },
      phase: { phaseId: "ship" },
    });
    expect(m.steps.map((s) => s.kind)).toEqual(["merged"]);
    expect(m.events[0]).toMatchObject({ type: "change.merged", payload: { sha: "abc" } });
  });

  test("applies the start rule to dependencies even under build", () => {
    const r = refused(
      decideMerge(startedAt("ship"), FLOW, { ...OK, unmerged: [cid("d1")] }, "abc", facts()),
    );
    expect(issuesOf(r).map((i) => i.source)).toEqual(["dependency"]);
  });
});
