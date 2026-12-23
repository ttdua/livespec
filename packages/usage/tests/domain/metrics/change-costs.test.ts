import { describe, expect, test } from "bun:test";
import {
  costPerChange,
  costPerMergedChange,
  costPerPhase,
} from "../../../src/domain/metrics/change-costs.ts";
import { change, costByInput, rec, unpricedCost } from "../../test-support/metrics-fixtures.ts";

const A = change("A");
const B = change("B");

const merged = new Set([A, B]);

describe("costPerMergedChange", () => {
  test("mean over the merged changes' records", () => {
    // C (open, 10 USD) is not in the merged-change records the caller passes.
    const records = [
      rec({ changeId: A, cost: 4_000_000_000 }),
      rec({ changeId: B, cost: 2_000_000_000 }),
    ];
    expect(costPerMergedChange(records, merged, costByInput)).toEqual({
      status: "priced",
      nanoUsd: 3_000_000_000,
    });
  });

  test("a merged change without records still counts in the divisor", () => {
    expect(costPerMergedChange([rec({ changeId: A, cost: 4 })], merged, costByInput)).toEqual({
      status: "priced",
      nanoUsd: 2,
    });
  });

  test("one merged change without records is priced 0, not none", () => {
    expect(costPerMergedChange([], new Set([A]), costByInput)).toEqual({
      status: "priced",
      nanoUsd: 0,
    });
  });

  test("records of other changes are ignored", () => {
    const records = [rec({ changeId: A, cost: 4 }), rec({ changeId: change("C"), cost: 100 })];
    expect(costPerMergedChange(records, new Set([A]), costByInput)).toEqual({
      status: "priced",
      nanoUsd: 4,
    });
  });

  test("none when no change merged", () => {
    expect(costPerMergedChange([rec({ changeId: A, cost: 5 })], new Set(), costByInput)).toBe(
      "none",
    );
  });

  test("mean rounds half up", () => {
    const records = [rec({ changeId: A, cost: 1 }), rec({ changeId: B, cost: 2 })];
    expect(costPerMergedChange(records, merged, costByInput)).toEqual({
      status: "priced",
      nanoUsd: 2,
    });
  });

  test("partial keeps its unpriced records", () => {
    const records = [rec({ changeId: A, cost: 4 }), rec({ changeId: B, modelId: "x/none" })];
    const costOf = (r: (typeof records)[number]) =>
      r.modelId === "x/none" ? unpricedCost() : costByInput(r);
    expect(costPerMergedChange(records, merged, costOf)).toEqual({
      status: "partial",
      nanoUsd: 2,
      unpricedRecords: 1,
    });
  });

  test("unpriced is returned unchanged", () => {
    const records = [rec({ changeId: A }), rec({ changeId: B })];
    expect(costPerMergedChange(records, merged, unpricedCost)).toEqual({
      status: "unpriced",
      unpricedRecords: 2,
    });
  });
});

describe("per change and per phase", () => {
  const records = [
    rec({ changeId: A, phaseKind: "plan", cost: 1 }),
    rec({ changeId: A, phaseKind: "build", cost: 2 }),
    rec({ changeId: B, phaseKind: "build", cost: 4 }),
    rec({ cost: 8 }),
  ];

  test("per change skips records without a change", () => {
    expect(costPerChange(records, costByInput)).toEqual([
      { changeId: A, cost: { status: "priced", nanoUsd: 3 } },
      { changeId: B, cost: { status: "priced", nanoUsd: 4 } },
    ]);
  });

  test("per phase keeps a null phase row", () => {
    expect(costPerPhase(records, costByInput)).toEqual([
      { phaseKind: "plan", cost: { status: "priced", nanoUsd: 1 } },
      { phaseKind: "build", cost: { status: "priced", nanoUsd: 6 } },
      { phaseKind: null, cost: { status: "priced", nanoUsd: 8 } },
    ]);
  });
});
