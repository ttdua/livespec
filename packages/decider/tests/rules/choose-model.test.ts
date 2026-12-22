import { describe, expect, test } from "bun:test";
import { idOf, type ModelRef, type ModelTier, type TagNeed } from "@livespec/contracts";
import type { RuleCandidate } from "../../src/rules/candidate.ts";
import { chooseModel, chooseRoundFour } from "../../src/rules/choose-model.ts";

const needs: TagNeed[] = [{ tag: "backend", weight: "core" }];
const ref = (id: string): ModelRef => ({ agentId: idOf("agent", "test"), modelId: id });
const cand = (id: string, tier: ModelTier, backend: number, cost?: number): RuleCandidate => ({
  model: ref(id),
  tier,
  scores: { backend },
  ...(cost === undefined ? {} : { costPerMTokens: cost }),
});

function pick(result: ReturnType<typeof chooseModel>) {
  if (!result.ok) throw new Error(`unexpected error ${result.error.code}`);
  return {
    id: result.value.candidate.model.modelId,
    rule: result.value.rule,
    fit: result.value.fit,
  };
}

describe("chooseModel", () => {
  test("best fit in the cut tier", () => {
    const r = chooseModel({
      candidates: [cand("a", "broad", 0.7), cand("b", "broad", 0.9)],
      needs,
      tier: "broad",
      allowTierDown: true,
    });
    expect(pick(r)).toEqual({ id: "b", rule: "cut", fit: 0.9 });
  });

  test("cheaper peer on equal fit", () => {
    const r = chooseModel({
      candidates: [cand("a", "broad", 0.8, 6), cand("b", "broad", 0.8, 3)],
      needs,
      tier: "broad",
      allowTierDown: true,
    });
    expect(pick(r).id).toBe("b");
  });

  test("given order breaks a full tie", () => {
    const r = chooseModel({
      candidates: [cand("a", "broad", 0.8), cand("b", "broad", 0.8)],
      needs,
      tier: "broad",
      allowTierDown: true,
    });
    expect(pick(r).id).toBe("a");
  });

  test("tier moves down, never to frontier", () => {
    const r = chooseModel({
      candidates: [cand("d", "deep", 0.4), cand("f", "frontier", 0.9), cand("b", "broad", 0.7)],
      needs,
      tier: "deep",
      allowTierDown: true,
    });
    expect(pick(r)).toMatchObject({ id: "b", rule: "tier-down" });
  });

  test("no move with tier down off", () => {
    const r = chooseModel({
      candidates: [cand("d", "deep", 0.4), cand("b", "broad", 0.9)],
      needs,
      tier: "deep",
      allowTierDown: false,
    });
    expect(pick(r)).toMatchObject({ id: "d", rule: "below-threshold" });
  });

  test("empty tier with tier down off", () => {
    const r = chooseModel({
      candidates: [cand("b", "broad", 0.9)],
      needs,
      tier: "deep",
      allowTierDown: false,
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe("no-candidate");
  });

  test("tier never moves up", () => {
    const r = chooseModel({
      candidates: [cand("b", "basic", 0.3), cand("d", "deep", 0.8)],
      needs,
      tier: "basic",
      allowTierDown: true,
    });
    expect(pick(r)).toMatchObject({ id: "b", rule: "below-threshold" });
  });

  test("nothing in or below the cut tier", () => {
    const r = chooseModel({
      candidates: [cand("d", "deep", 0.8)],
      needs,
      tier: "basic",
      allowTierDown: true,
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe("no-candidate");
  });

  test("nothing reaches the threshold", () => {
    const r = chooseModel({
      candidates: [cand("a", "broad", 0.3), cand("b", "broad", 0.5)],
      needs,
      tier: "broad",
      allowTierDown: true,
    });
    expect(pick(r)).toMatchObject({ id: "b", rule: "below-threshold" });
  });

  test("cut gives frontier", () => {
    const r = chooseModel({
      candidates: [cand("f", "frontier", 0.8)],
      needs,
      tier: "frontier",
      allowTierDown: true,
    });
    expect(pick(r)).toMatchObject({ id: "f", rule: "frontier" });
  });

  test("frontier is not a move target", () => {
    const r = chooseModel({
      candidates: [cand("f", "frontier", 0.9), cand("b", "broad", 0.4)],
      needs,
      tier: "deep",
      allowTierDown: true,
    });
    expect(pick(r)).toMatchObject({ id: "b", rule: "below-threshold" });
  });

  test("only frontier outside a frontier cut", () => {
    const r = chooseModel({
      candidates: [cand("f", "frontier", 0.9)],
      needs,
      tier: "broad",
      allowTierDown: true,
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe("no-candidate");
  });

  test("reviewer avoids the implementer's model", () => {
    const r = chooseModel({
      candidates: [cand("a", "broad", 0.9), cand("b", "broad", 0.7)],
      needs,
      tier: "broad",
      allowTierDown: true,
      avoid: ref("a"),
    });
    expect(pick(r)).toMatchObject({ id: "b", rule: "cut" });
  });

  test("verifier avoids implementer below threshold", () => {
    const r = chooseModel({
      candidates: [cand("a", "broad", 0.9), cand("b", "broad", 0.4)],
      needs,
      tier: "broad",
      allowTierDown: true,
      avoid: ref("a"),
    });
    expect(pick(r)).toMatchObject({ id: "b", rule: "below-threshold" });
  });

  test("reviewer keeps the only model", () => {
    const r = chooseModel({
      candidates: [cand("a", "broad", 0.9)],
      needs,
      tier: "broad",
      allowTierDown: true,
      avoid: ref("a"),
    });
    expect(pick(r).id).toBe("a");
  });

  test("no candidate", () => {
    const r = chooseModel({ candidates: [], needs, tier: "broad", allowTierDown: true });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe("no-candidate");
  });
});

describe("chooseRoundFour", () => {
  const offer = (candidates: RuleCandidate[]) => ({ candidates, efforts: ["xhigh" as const] });

  test("best usable in the lowest tier", () => {
    const r = chooseRoundFour(offer([cand("a", "deep", 0.7), cand("b", "deep", 0.9)]), needs);
    expect(pick(r)).toMatchObject({ id: "b", rule: "fix-round-four" });
  });

  test("none usable takes the best of the offer", () => {
    const r = chooseRoundFour(offer([cand("a", "deep", 0.4), cand("f", "frontier", 0.5)]), needs);
    expect(pick(r)).toMatchObject({ id: "f", rule: "fix-round-four" });
  });

  test("empty offer", () => {
    const r = chooseRoundFour(offer([]), needs);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe("no-candidate");
  });
});
