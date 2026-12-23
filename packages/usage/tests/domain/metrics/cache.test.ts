import { describe, expect, test } from "bun:test";
import { cacheMetrics } from "../../../src/domain/metrics/cache.ts";
import { at, rec } from "../../test-support/metrics-fixtures.ts";
import { idOf } from "@livespec/contracts";

const S = idOf("session", "s1");
const tokens = (input: number, cacheRead: number) => ({
  input,
  output: 0,
  cacheRead,
  cacheWrite: 0,
});

describe("cacheMetrics", () => {
  test("hit rate per role", () => {
    const m = cacheMetrics([
      rec({ role: "implementer", tokens: tokens(100, 900) }),
      rec({ role: "reviewer", tokens: tokens(500, 500) }),
      rec({ role: "scout", tokens: tokens(0, 0) }),
    ]);
    expect(m.byRole).toEqual([
      { role: "implementer", hitRate: 0.9 },
      { role: "reviewer", hitRate: 0.5 },
      { role: "scout" },
    ]);
  });

  const step = (ms: number, effort: "medium" | "high", cacheRead: number, id?: string) =>
    rec({
      ...(id === undefined ? {} : { id: idOf("usage-record", id) }),
      sessionId: S,
      modelId: "m/x",
      effort,
      at: at(ms),
      tokens: tokens(0, cacheRead),
    });

  test("loss after effort change", () => {
    const m = cacheMetrics([step(1, "medium", 10_000), step(2, "high", 1_000)]);
    expect(m.byModel[0]?.lossesAfterEffortChange).toBe(1);
  });

  test("same effort is not a loss", () => {
    const m = cacheMetrics([step(1, "medium", 10_000), step(2, "medium", 1_000)]);
    expect(m.byModel[0]?.lossesAfterEffortChange).toBe(0);
  });

  test("a drop of less than half is not a loss; zero previous read is not a loss", () => {
    expect(
      cacheMetrics([step(1, "medium", 10_000), step(2, "high", 5_000)]).byModel[0]
        ?.lossesAfterEffortChange,
    ).toBe(0);
    expect(
      cacheMetrics([step(1, "medium", 0), step(2, "high", 0)]).byModel[0]?.lossesAfterEffortChange,
    ).toBe(0);
  });

  test("steps are ordered by instant then id, not by input order", () => {
    const m = cacheMetrics([step(2, "high", 1_000, "b"), step(1, "medium", 10_000, "a")]);
    expect(m.byModel[0]?.lossesAfterEffortChange).toBe(1);
    const ties = cacheMetrics([step(1, "high", 1_000, "b"), step(1, "medium", 10_000, "a")]);
    expect(ties.byModel[0]?.lossesAfterEffortChange).toBe(1);
  });
});
