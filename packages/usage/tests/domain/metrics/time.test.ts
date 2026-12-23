import { describe, expect, test } from "bun:test";
import { at, change, changeFact, HOUR, requestFact } from "../../test-support/metrics-fixtures.ts";
import { timeMetrics } from "../../../src/domain/metrics/time.ts";

const run = (f: Partial<Parameters<typeof timeMetrics>[0]>) =>
  timeMetrics({ changes: [], requests: [], now: at(20 * HOUR), ...f });

describe("time per phase", () => {
  test("phase ends at next entry or merge", () => {
    const changes = [
      changeFact({ kind: "merged", at: at(14 * HOUR) }),
      changeFact({ kind: "phase-entered", phaseKind: "plan", at: at(10 * HOUR) }),
      changeFact({ kind: "phase-entered", phaseKind: "build", at: at(11 * HOUR) }),
    ];
    expect(run({ changes }).timePerPhaseMs).toEqual([
      { phaseKind: "plan", ms: HOUR },
      { phaseKind: "build", ms: 3 * HOUR },
    ]);
  });

  test("open phase runs to now", () => {
    const changes = [changeFact({ kind: "phase-entered", phaseKind: "review", at: at(10 * HOUR) })];
    expect(run({ changes, now: at(13 * HOUR) }).timePerPhaseMs).toEqual([
      { phaseKind: "review", ms: 3 * HOUR },
    ]);
  });

  test("abandon ends the phase; changes are independent", () => {
    const c2 = change("c2");
    const changes = [
      changeFact({ kind: "phase-entered", phaseKind: "build", at: at(1 * HOUR) }),
      changeFact({ kind: "abandoned", at: at(2 * HOUR) }),
      changeFact({ kind: "phase-entered", phaseKind: "build", changeId: c2, at: at(1 * HOUR) }),
      changeFact({ kind: "merged", changeId: c2, at: at(4 * HOUR) }),
    ];
    expect(run({ changes }).timePerPhaseMs).toEqual([{ phaseKind: "build", ms: 4 * HOUR }]);
  });
});

describe("waiting", () => {
  test("answered request", () => {
    const requests = [
      requestFact({ openedAt: at(10 * HOUR), answeredAt: at(10 * HOUR + 20 * 60_000) }),
    ];
    expect(run({ requests }).waiting).toEqual({ answeredMs: 20 * 60_000, answered: 1, open: [] });
  });

  test("open request ages", () => {
    const r = requestFact({ openedAt: at(9 * HOUR) });
    expect(run({ requests: [r], now: at(12 * HOUR) }).waiting).toEqual({
      answeredMs: 0,
      answered: 0,
      open: [{ requestId: r.requestId, ageMs: 3 * HOUR }],
    });
  });
});
