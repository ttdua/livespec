import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { issuesByChange } from "../../src/domain/change-issues.ts";
import type { Brief, ShapingOutcome } from "../../src/domain/shaping.ts";

const c1 = idOf("change", "c1");
const c2 = idOf("change", "c2");

const change = (covers: number[]) => ({
  base: "b",
  intent: "i",
  scope: "s",
  outOfScope: "o",
  affected: [],
  constraints: [],
  openQuestions: [],
  priority: "normal" as const,
  dependsOn: [],
  tags: [],
  covers,
});

const brief = (
  changes: number[][],
  amendments: { id: typeof c1; covers: number[] }[] = [],
): Brief => ({
  decisions: [],
  changes: changes.map(change),
  amendments: amendments.map((a) => ({ changeId: a.id, note: "n", covers: a.covers })),
});

const outcome = (
  created: { id: typeof c1; index: number }[],
  amended: { id: typeof c1 }[] = [],
): ShapingOutcome => ({
  created: created.map((c) => ({ ...c, name: "n" })),
  amended: amended.map((a) => ({ ...a, name: "n" })),
});

describe("issuesByChange", () => {
  test("created via index", () => {
    const map = issuesByChange([
      { brief: brief([[12, 9]]), outcome: outcome([{ id: c1, index: 0 }]) },
    ]);
    expect(map.get(c1)).toEqual([9, 12]);
  });

  test("amended via changeId", () => {
    const map = issuesByChange([
      { brief: brief([], [{ id: c2, covers: [10] }]), outcome: outcome([], [{ id: c2 }]) },
    ]);
    expect(map.get(c2)).toEqual([10]);
  });

  test("entry without created change is skipped", () => {
    const map = issuesByChange([
      { brief: brief([[12], [14]]), outcome: outcome([{ id: c1, index: 1 }]) },
    ]);
    expect(map.get(c1)).toEqual([14]);
    expect(map.size).toBe(1);
  });

  test("merges two Shapings, distinct and sorted", () => {
    const map = issuesByChange([
      { brief: brief([[12]]), outcome: outcome([{ id: c1, index: 0 }]) },
      { brief: brief([], [{ id: c1, covers: [14, 12] }]), outcome: outcome([], [{ id: c1 }]) },
    ]);
    expect(map.get(c1)).toEqual([12, 14]);
  });

  test("empty covers adds no entry", () => {
    const map = issuesByChange([{ brief: brief([[]]), outcome: outcome([{ id: c1, index: 0 }]) }]);
    expect(map.size).toBe(0);
  });
});
