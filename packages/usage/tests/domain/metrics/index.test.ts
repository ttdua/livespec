import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { computeWorkflowMetrics } from "../../../src/domain/metrics/index.ts";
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
} from "../../test-support/metrics-fixtures.ts";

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

  test("merged-change mean is over the merged facts of the window", () => {
    const b = change("B");
    const m = computeWorkflowMetrics({
      records,
      mergedChangeRecords: records,
      facts: {
        ...facts,
        changes: [
          changeFact({ kind: "merged", changeId: a, at: at(1) }),
          changeFact({ kind: "merged", changeId: b, at: at(1) }),
        ],
      },
      unitAttempts: [attempt],
      costOf: costByInput,
      now: at(2 * HOUR),
    });
    expect(m.costPerMergedChange).toEqual({ status: "priced", nanoUsd: 3 });
  });

  test("no merged fact → none even with records", () => {
    const m = computeWorkflowMetrics({
      records,
      mergedChangeRecords: records,
      facts,
      unitAttempts: [attempt],
      costOf: costByInput,
      now: at(2 * HOUR),
    });
    expect(m.costPerMergedChange).toBe("none");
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
