import { describe, expect, test } from "bun:test";
import type { RuleCandidate } from "@livespec/decider";
import { launchInputsOf, type LaunchInputs } from "../../src/server/launch-inputs.ts";
import { modelRef } from "../testing/index.ts";

const A: RuleCandidate = {
  model: modelRef("model-a"),
  tier: "basic",
  scores: { backend: 0.8, frontend: 0.4 },
  costPerMTokens: 2,
  efforts: ["low", "high"],
};
const B: RuleCandidate = { ...A, model: modelRef("model-b") };
const OTHER_AGENT: RuleCandidate = {
  ...A,
  model: { ...A.model, agentId: modelRef("x").agentId },
};

const INPUTS: LaunchInputs = {
  free: [A, B],
  busy: [],
  mode: "standard",
  frontier: false,
  emptyTier: "up",
  reviewerIndependence: false,
  priority: "normal",
  signals: [],
  cutPoints: 0,
};

const withA = (over: Partial<RuleCandidate>): Partial<LaunchInputs> => ({
  free: [{ ...A, ...over }, B],
});

describe("launch inputs", () => {
  test("equal inputs give equal strings", () => {
    expect(launchInputsOf(structuredClone(INPUTS))).toBe(launchInputsOf(INPUTS));
  });

  test("the order of the candidates does not count", () => {
    const reordered = { ...INPUTS, free: [B, A] };
    expect(launchInputsOf(reordered)).toBe(launchInputsOf(INPUTS));
    const busy = { ...INPUTS, free: [], busy: [B, OTHER_AGENT, A] };
    expect(launchInputsOf({ ...busy, busy: [A, B, OTHER_AGENT] })).toBe(launchInputsOf(busy));
  });

  test("the order of the scores does not count", () => {
    const reordered = { ...INPUTS, ...withA({ scores: { frontend: 0.4, backend: 0.8 } }) };
    expect(launchInputsOf(reordered)).toBe(launchInputsOf(INPUTS));
  });

  const changes: readonly (readonly [string, Partial<LaunchInputs>])[] = [
    ["a candidate moving from free to busy", { free: [B], busy: [A] }],
    ["a tier", withA({ tier: "broad" })],
    ["a score", withA({ scores: { backend: 0.9, frontend: 0.4 } })],
    ["a cost", withA({ costPerMTokens: 3 })],
    ["the efforts", withA({ efforts: ["low"] })],
    ["the mode", { mode: "premium" }],
    ["the frontier switch", { frontier: true }],
    ["emptyTier", { emptyTier: "down" }],
    ["reviewerIndependence", { reviewerIndependence: true }],
    ["the priority", { priority: "high" }],
    ["the risk signals", { signals: ["migration"] }],
    ["the cut point counter", { cutPoints: 1 }],
  ];

  test.each(changes)("%s gives another string", (_name, over) => {
    expect(launchInputsOf({ ...INPUTS, ...over })).not.toBe(launchInputsOf(INPUTS));
  });
});
