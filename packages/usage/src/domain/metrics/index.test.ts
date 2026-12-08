import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { computeWorkflowMetrics } from "./index.ts";
import {
  at,
  attemptFact,
  change,
  changeFact,
  costByInput,
  decisionFact,
  HOUR,
  requestFact,
  rec,
  reviewFact,
  unit,
} from "./fixtures.ts";

describe("computeWorkflowMetrics", () => {
  const a = change("A");
  const attempt = attemptFact({ changeId: a, unitId: unit("u1"), at: at(10) });
  const records = [
    rec({
      changeId: a,
      unitId: unit("u1"),
      phaseKind: "build",
      sessionId: idOf("session", "s1"),
      tier: "broad",
      cost: 6,
      at: at(5),
    }),
  ];
  const facts = {
    changes: [changeFact({ kind: "phase-entered", phaseKind: "build", changeId: a, at: at(0) })],
    requests: [requestFact({ kind: "stuck", openedAt: at(0) })],
    reviews: [reviewFact({ findings: 3 })],
    attempts: [attempt],
    decisions: [decisionFact()],
  };

  test("composes every family on one fixture", () => {
    const m = computeWorkflowMetrics({
      records,
      mergedChangeRecords: records,
      facts,
      unitAttempts: [attempt],
      costOf: costByInput,
      targetMix: { broad: 100 },
      now: at(2 * HOUR),
    });
    expect(m.costPerChange).toEqual([{ changeId: a, cost: { status: "priced", nanoUsd: 6 } }]);
    expect(m.costPerPhase[0]?.phaseKind).toBe("build");
    expect(m.costPerMergedChange).toEqual({ status: "priced", nanoUsd: 6 });
    expect(m.units.firstAttemptGreenRate).toBe(1);
    expect(m.units.costPerRound[0]?.round).toBe(1);
    expect(m.stuckCount).toBe(1);
    expect(m.findingsPerReview).toBe(3);
    expect(m.decider[0]?.answersByEntry).toEqual({ jev: 1 });
    expect(m.cache.byRole[0]?.role).toBe("implementer");
    expect(m.tierMix.actual.broad).toBe(100);
    expect(m.tierMix.target).toEqual({ broad: 100 });
    expect(m.timePerPhaseMs).toEqual([{ phaseKind: "build", ms: 2 * HOUR }]);
    expect(m.waiting.open).toHaveLength(1);
  });

  test("empty input", () => {
    const m = computeWorkflowMetrics({
      records: [],
      mergedChangeRecords: [],
      facts: { changes: [], requests: [], reviews: [], attempts: [], decisions: [] },
      unitAttempts: [],
      costOf: costByInput,
      now: at(0),
    });
    expect(m.costPerMergedChange).toBe("none");
    expect(m.tierMix.actual).toEqual({});
  });
});
