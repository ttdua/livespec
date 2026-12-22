import { describe, expect, test } from "bun:test";
import { idOf, type ModelCandidate } from "@livespec/contracts";
import { candidateState, strongestTags } from "../../src/domain/candidate-facts.ts";

describe("strongestTags", () => {
  test("operating traits are ignored even when highest", () => {
    expect(strongestTags({ speed: 1, backend: 0.2 })).toEqual(["backend"]);
  });

  test("ties follow the capability tag order", () => {
    expect(strongestTags({ testing: 0.5, backend: 0.5, data: 0.5 })).toEqual([
      "backend",
      "data",
      "testing",
    ]);
  });

  test("scores of 0 are dropped and at most 3 are kept", () => {
    expect(
      strongestTags({ infrastructure: 0, backend: 0.9, testing: 0.8, frontend: 0.7, data: 0.6 }),
    ).toEqual(["backend", "testing", "frontend"]);
  });

  test("no scores gives no tags", () => {
    expect(strongestTags({})).toEqual([]);
  });
});

describe("candidateState", () => {
  const model = { agentId: idOf("agent", "a"), modelId: "m" };
  const base: ModelCandidate = { model, tier: "basic", scores: {} };

  test("a model supporting only max has no offerable efforts", () => {
    expect(candidateState({ ...base, efforts: ["max"] }, []).efforts).toEqual([]);
  });

  test("empty scores give fit 0", () => {
    expect(candidateState(base, [{ tag: "backend", weight: "core" }]).fit).toBe(0);
  });
});
