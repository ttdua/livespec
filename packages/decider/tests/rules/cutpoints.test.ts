import { describe, expect, test } from "bun:test";
import {
  cutPointsFor,
  frontierCut,
  quantileAt,
  SEED_CUTPOINTS,
  tierOf,
} from "../../src/rules/cutpoints.ts";

const window = (...groups: readonly (readonly [number, number])[]): number[] =>
  groups.flatMap(([count, score]) => Array.from({ length: count }, () => score));

const ties = window([100, 1.0], [60, 1.5], [40, 2.0]);

describe("cutPointsFor", () => {
  test("seed below 100 scores", () => {
    const result = cutPointsFor(window([99, 1.0]), "standard", true);
    expect(result.cutPoints).toEqual(SEED_CUTPOINTS.standard);
    expect(result.source).toBe("seed");
  });

  test("seed in standard mode", () => {
    const { cutPoints } = cutPointsFor([], "standard", true);
    expect(tierOf(0.8, cutPoints)).toBe("basic");
    expect(tierOf(1.3, cutPoints)).toBe("broad");
    expect(tierOf(1.8, cutPoints)).toBe("deep");
  });

  test("seed in budget and premium modes", () => {
    const budget = cutPointsFor([], "budget", true).cutPoints;
    expect(tierOf(1.3, budget)).toBe("basic");
    expect(tierOf(2.0, budget)).toBe("deep");
    const premium = cutPointsFor([], "premium", true).cutPoints;
    expect(tierOf(0.5, premium)).toBe("broad");
    expect(tierOf(2.0, premium)).toBe("frontier");
  });

  test("frontier switch off", () => {
    const { cutPoints } = cutPointsFor([], "premium", false);
    expect(tierOf(2.5, cutPoints)).toBe("deep");
  });

  test("positions in a window of 200", () => {
    const scores = Array.from({ length: 200 }, (_, i) => (i + 1) / 100);
    const { cutPoints } = cutPointsFor(scores, "standard", true);
    expect(cutPoints.basicMax).toBe(0.4);
    expect(cutPoints.broadMax).toBe(1.46);
  });

  test("window cut points send ties to the lower tier", () => {
    const { cutPoints, source } = cutPointsFor(ties, "standard", true);
    expect(source).toBe("window");
    expect(tierOf(1.0, cutPoints)).toBe("basic");
    expect(tierOf(1.5, cutPoints)).toBe("broad");
    expect(tierOf(2.0, cutPoints)).toBe("deep");
  });

  test("window frontier cap", () => {
    const scores = window([100, 1.0], [94, 1.5], [6, 2.5]);
    const { cutPoints } = cutPointsFor(scores, "premium", true);
    expect(tierOf(2.5, cutPoints)).toBe("frontier");
    expect(tierOf(1.5, cutPoints)).toBe("deep");
    expect(tierOf(1.0, cutPoints)).toBe("broad");
  });

  test("only the latest 200 count", () => {
    const old = cutPointsFor([...window([100, 0.1]), ...ties], "standard", true);
    expect(old.cutPoints).toEqual(cutPointsFor(ties, "standard", true).cutPoints);
  });

  test("window of exactly 100 is used", () => {
    expect(cutPointsFor(window([100, 1.0]), "standard", true).source).toBe("window");
  });
});

describe("quantileAt", () => {
  test("returns the score at the percent position", () => {
    expect(quantileAt([0.1, 0.2, 0.3, 0.4], 50)).toBe(0.2);
  });
});

describe("frontierCut", () => {
  test("returns the lowest score above broadMax that fits the cap", () => {
    const sorted = Array.from({ length: 100 }, (_, k) => (k + 1) / 100);
    expect(frontierCut(sorted, 0.5, 3)).toBe(0.98);
  });
});
