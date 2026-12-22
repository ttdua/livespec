import { describe, expect, test } from "bun:test";
import { idOf, type Result } from "@livespec/contracts";
import type { InvalidModel } from "../../src/domain/issues.ts";
import { applyUserEdit } from "../../src/domain/validate-model-edit.ts";
import type { WorkerModel } from "../../src/domain/values.ts";

const pi = idOf("agent", "pi");

function base(overrides: Partial<WorkerModel> = {}): WorkerModel {
  return {
    ref: { agentId: pi, modelId: "openai/gpt-6" },
    enabled: true,
    available: true,
    thinkingLevels: ["low", "high"],
    cost: {},
    ...overrides,
  };
}

function value<T>(r: Result<T, InvalidModel>): T {
  if (!r.ok) throw new Error(`expected ok, got ${r.error.message}`);
  return r.value;
}

function issuePaths(r: Result<WorkerModel, InvalidModel>): string[] {
  return r.ok ? [] : r.error.details.issues.map((i) => i.path);
}

describe("applyUserEdit validation", () => {
  test("out-of-range score is refused with its path", () => {
    const r = applyUserEdit(base(), { scores: { frontend: 1.2 } });
    expect(!r.ok && r.error.code).toBe("invalid-model");
    expect(issuePaths(r)).toContain("scores.frontend");
  });

  test("negative cost is refused with its path", () => {
    expect(issuePaths(applyUserEdit(base(), { cost: { input: -1 } }))).toContain("cost.input");
  });

  test("session limit below 1 is refused with its path", () => {
    expect(issuePaths(applyUserEdit(base(), { sessionLimit: 0 }))).toContain("sessionLimit");
  });
});

describe("applyUserEdit sources", () => {
  test("tier, scores and trait edits record the user source", () => {
    const m = value(
      applyUserEdit(base(), { tier: "deep", scores: { backend: 0.9 }, breaksCache: true }),
    );
    expect(m.tier).toBe("deep");
    expect(m.tierSource).toBe("user");
    expect(m.scores?.backend).toBe(0.9);
    expect(m.scoresSource).toBe("user");
    expect(m.breaksCache).toBe(true);
    expect(m.breaksCacheSource).toBe("user");
  });

  test("null clears the field and its source", () => {
    const m = base({
      tier: "deep",
      tierSource: "decider",
      breaksCache: true,
      breaksCacheSource: "seed",
    });
    const cleared = value(applyUserEdit(m, { tier: null, breaksCache: null }));
    expect(cleared.tier).toBeUndefined();
    expect(cleared.tierSource).toBeUndefined();
    expect(cleared.breaksCache).toBeUndefined();
    expect(cleared.breaksCacheSource).toBeUndefined();
  });

  test("scores merge per key", () => {
    const m = base({ scores: { backend: 0.5, frontend: 0.4 } });
    const next = value(applyUserEdit(m, { scores: { backend: 0.9 } }));
    expect(next.scores).toEqual({ backend: 0.9, frontend: 0.4 });
  });

  test("cost replaces the whole cost", () => {
    const m = base({ cost: { input: 3, output: 15, cacheRead: 1 } });
    expect(value(applyUserEdit(m, { cost: { input: 1 } })).cost).toEqual({ input: 1 });
  });
});
