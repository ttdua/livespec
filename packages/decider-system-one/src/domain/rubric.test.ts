import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { RUBRIC_VERSION, SESSION_RUBRIC } from "./rubric.ts";

const WHAT = {
  tiers: {
    basic: "follows a clear pattern already in the repository; mechanical edits",
    broad: "an ordinary feature or fix across a few modules, with precedent",
    deep: "new design, coordination across many modules, or non-trivial algorithms or concurrency",
    frontier: "no known solution path, large ambiguity, or correctness very hard to check",
  },
  efforts: {
    low: "mechanical change with immediate feedback; mistakes are cheap",
    medium: "routine work, checked by tests",
    high: "mistakes are costly or slow to notice: data, security, public API, wide blast radius",
    xhigh: "irreversible, or the work already failed before",
  },
} as const;

/** One entry per version ever released; never remove an entry. */
const FINGERPRINTS: Record<number, string> = {
  1: "5d91e58894582adab109f12b5330b9c60b8142f2da12ebd6a65928e31936b26b",
};

describe("session rubric", () => {
  test("version is 1", () => {
    expect(RUBRIC_VERSION).toBe(1);
    expect(SESSION_RUBRIC.version).toBe(1);
  });

  test("level what texts are the specified ones", () => {
    expect(
      Object.fromEntries(Object.entries(SESSION_RUBRIC.tiers).map(([k, l]) => [k, l.what])),
    ).toEqual(WHAT.tiers);
    expect(
      Object.fromEntries(Object.entries(SESSION_RUBRIC.efforts).map(([k, l]) => [k, l.what])),
    ).toEqual(WHAT.efforts);
  });

  test("every level has not_for and an example", () => {
    for (const level of [
      ...Object.values(SESSION_RUBRIC.tiers),
      ...Object.values(SESSION_RUBRIC.efforts),
    ]) {
      expect(level.not_for.length).toBeGreaterThan(0);
      expect(level.examples.length).toBeGreaterThan(0);
    }
  });

  test("instructions inspect work, facts and workProfile and state their axis", () => {
    const inspect = ["`work`", "`facts`", "`workProfile`"];
    expect(SESSION_RUBRIC.tierInstruction.inspect).toEqual(inspect);
    expect(SESSION_RUBRIC.effortInstruction.inspect).toEqual(inspect);
    expect(SESSION_RUBRIC.tierInstruction.focus).toContain("capability");
    expect(SESSION_RUBRIC.effortInstruction.focus).toContain("care");
    expect(SESSION_RUBRIC.tierInstruction.focus).toContain("absolute terms");
    expect(SESSION_RUBRIC.effortInstruction.focus).toContain("absolute terms");
  });

  test("an edit without a version bump changes the fingerprint", () => {
    const hash = createHash("sha256").update(JSON.stringify(SESSION_RUBRIC)).digest("hex");
    expect(hash).toBe(FINGERPRINTS[RUBRIC_VERSION] ?? "");
  });
});
