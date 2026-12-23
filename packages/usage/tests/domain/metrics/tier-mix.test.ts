import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { at, rec } from "../../test-support/metrics-fixtures.ts";
import { tierMix } from "../../../src/domain/metrics/tier-mix.ts";

const s = (n: number) => idOf("session", `s${n}`);

describe("tierMix", () => {
  test("mix next to the target", () => {
    const records = [
      rec({ sessionId: s(1), tier: "broad" }),
      rec({ sessionId: s(2), tier: "broad" }),
      rec({ sessionId: s(3), tier: "broad" }),
      rec({ sessionId: s(4), tier: "deep" }),
    ];
    const target = { basic: 20, broad: 53, deep: 26, frontier: 1 };
    expect(tierMix(records, target)).toEqual({
      actual: { basic: 0, broad: 75, deep: 25, frontier: 0 },
      target,
    });
    expect(tierMix(records).target).toBeUndefined();
  });

  test("tier from the first tiered record of a session; sessions counted once", () => {
    const records = [
      rec({ sessionId: s(1), at: at(1) }),
      rec({ sessionId: s(1), at: at(2), tier: "deep" }),
      rec({ sessionId: s(1), at: at(3), tier: "basic" }),
    ];
    expect(tierMix(records).actual).toEqual({ basic: 0, broad: 0, deep: 100, frontier: 0 });
  });

  test("decider and sessionless records are excluded", () => {
    const records = [
      rec({ sessionId: s(1), tier: "broad" }),
      rec({ sessionId: s(2), tier: "deep", role: "decider" }),
      rec({ tier: "deep" }),
    ];
    expect(tierMix(records).actual.broad).toBe(100);
  });

  test("no tier → none; shares are unrounded", () => {
    const records = [
      rec({ sessionId: s(1) }),
      rec({ sessionId: s(2), tier: "basic" }),
      rec({ sessionId: s(3), tier: "basic" }),
    ];
    const a = tierMix(records).actual;
    expect(a.none).toBeCloseTo(33.3333333, 5);
    expect(a.basic).toBeCloseTo(66.6666667, 5);
  });
});
