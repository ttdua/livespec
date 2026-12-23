import { describe, expect, test } from "bun:test";
import { idOf, type ModelScoring } from "@livespec/contracts";
import { uniformScores } from "../fakes/scores.ts";
import { applyMeasuredLoss, applyScoring, applySeed } from "../../src/domain/sources.ts";
import type { WorkerModel } from "../../src/domain/values.ts";

const pi = idOf("agent", "pi");
const allScores = uniformScores;

function base(overrides: Partial<WorkerModel> = {}): WorkerModel {
  return {
    ref: { agentId: pi, modelId: "openai/gpt-6" },
    enabled: true,
    available: true,
    thinkingLevels: ["low"],
    cost: {},
    ...overrides,
  };
}

const scoring = (overrides: Partial<ModelScoring> = {}): ModelScoring => ({
  tier: "broad",
  scores: allScores(0.5),
  effortChangeBreaksCache: false,
  reason: "test",
  ...overrides,
});

function withoutTrait(): ModelScoring {
  const { effortChangeBreaksCache: _trait, ...rest } = scoring();
  return rest;
}

describe("applyScoring", () => {
  test("fills an unscored model with decider sources", () => {
    const m = applyScoring(base(), scoring());
    expect(m.tier).toBe("broad");
    expect(m.tierSource).toBe("decider");
    expect(m.scores).toEqual(allScores(0.5));
    expect(m.scoresSource).toBe("decider");
    expect(m.breaksCache).toBe(false);
    expect(m.breaksCacheSource).toBe("decider");
  });

  test("does not override a user tier", () => {
    const m = applyScoring(base({ tier: "deep", tierSource: "user" }), scoring());
    expect(m.tier).toBe("deep");
    expect(m.tierSource).toBe("user");
  });

  test("does not override a user trait", () => {
    const m = applyScoring(
      base({ breaksCache: false, breaksCacheSource: "user" }),
      scoring({ effortChangeBreaksCache: true }),
    );
    expect(m.breaksCache).toBe(false);
    expect(m.breaksCacheSource).toBe("user");
  });

  test("a scoring without a trait leaves the trait unchanged", () => {
    const m = applyScoring(base({ breaksCache: true, breaksCacheSource: "seed" }), withoutTrait());
    expect(m.breaksCache).toBe(true);
    expect(m.breaksCacheSource).toBe("seed");
  });
});

describe("applyMeasuredLoss", () => {
  test("a loss flags a user-false trait as measured true", () => {
    const m = applyMeasuredLoss(base({ breaksCache: false, breaksCacheSource: "user" }));
    expect(m.breaksCache).toBe(true);
    expect(m.breaksCacheSource).toBe("measured");
  });
});

describe("applySeed", () => {
  test("does not replace a decider trait", () => {
    const m = applySeed(base({ breaksCache: false, breaksCacheSource: "decider" }), {
      breaksCache: true,
      breaksCacheSource: "seed",
    });
    expect(m.breaksCache).toBe(false);
    expect(m.breaksCacheSource).toBe("decider");
  });

  test("replaces a seed trait", () => {
    const m = applySeed(base({ breaksCache: false, breaksCacheSource: "seed" }), {
      breaksCache: true,
      breaksCacheSource: "seed",
    });
    expect(m.breaksCache).toBe(true);
  });
});
