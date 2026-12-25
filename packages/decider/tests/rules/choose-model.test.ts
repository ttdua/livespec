import { describe, expect, test } from "bun:test";
import { idOf, type ModelRef, type ModelTier, type TagNeed } from "@livespec/contracts";
import type { RuleCandidate } from "../../src/rules/candidate.ts";
import {
  type ChooseModelInput,
  chooseModel,
  chooseRoundFour,
} from "../../src/rules/choose-model.ts";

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

type Choice = Partial<ChooseModelInput> & Pick<ChooseModelInput, "candidates" | "tier">;

const choose = (input: Choice) => chooseModel({ needs, emptyTier: "up", busy: [], ...input });

function refused(result: ReturnType<typeof chooseModel>): void {
  expect(result.ok ? result.value.candidate.model.modelId : result.error.code).toBe("no-candidate");
}

describe("used tier", () => {
  test("tier moves down, never to frontier", () => {
    const r = choose({
      candidates: [cand("f", "frontier", 0.9), cand("b", "broad", 0.7)],
      tier: "deep",
      emptyTier: "down",
    });
    expect(pick(r)).toMatchObject({ id: "b", rule: "tier-down" });
  });

  test("only frontier candidates outside a frontier cut", () => {
    refused(choose({ candidates: [cand("f", "frontier", 0.9)], tier: "broad" }));
  });

  test("empty tier moves up", () => {
    const r = choose({
      candidates: [cand("d", "deep", 0.9), cand("b", "broad", 0.7)],
      tier: "basic",
    });
    expect(pick(r)).toMatchObject({ id: "b", rule: "tier-up" });
  });

  test("setting picks the direction", () => {
    const candidates = [cand("a", "basic", 0.8), cand("d", "deep", 0.8)];
    const up = choose({ candidates, tier: "broad", emptyTier: "up" });
    const down = choose({ candidates, tier: "broad", emptyTier: "down" });
    expect(pick(up)).toMatchObject({ id: "d", rule: "tier-up" });
    expect(pick(down)).toMatchObject({ id: "a", rule: "tier-down" });
  });

  test("other direction as a last resort", () => {
    const up = choose({
      candidates: [cand("a", "basic", 0.8), cand("b", "broad", 0.8)],
      tier: "deep",
      emptyTier: "up",
    });
    const down = choose({
      candidates: [cand("b", "broad", 0.8), cand("d", "deep", 0.8)],
      tier: "basic",
      emptyTier: "down",
    });
    expect(pick(up)).toMatchObject({ id: "b", rule: "tier-down" });
    expect(pick(down)).toMatchObject({ id: "b", rule: "tier-up" });
  });

  test.each(["up", "down"] as const)("weak fit does not leave the tier with %s", (emptyTier) => {
    const r = choose({
      candidates: [cand("d", "deep", 0.4), cand("b", "broad", 0.9)],
      tier: "deep",
      emptyTier,
    });
    expect(pick(r)).toMatchObject({ id: "d", rule: "below-threshold" });
  });

  test("a moved choice with a weak fit is named by its move", () => {
    const r = choose({ candidates: [cand("b", "broad", 0.4)], tier: "basic" });
    expect(pick(r)).toEqual({ id: "b", rule: "tier-up", fit: 0.4 });
  });

  test("busy tier is not empty", () => {
    refused(
      choose({
        candidates: [cand("b", "broad", 0.9)],
        busy: [cand("a", "basic", 0.9)],
        tier: "basic",
      }),
    );
  });

  test("busy target of a move is waited for", () => {
    refused(
      choose({
        candidates: [cand("d", "deep", 0.9)],
        busy: [cand("b", "broad", 0.9)],
        tier: "basic",
      }),
    );
  });

  test("a busy peer does not hold back a free candidate of the tier", () => {
    const r = choose({
      candidates: [cand("b", "basic", 0.7)],
      busy: [cand("a", "basic", 0.9)],
      tier: "basic",
    });
    expect(pick(r)).toEqual({ id: "b", rule: "cut", fit: 0.7 });
  });

  test("no candidate", () => {
    refused(choose({ candidates: [], tier: "broad" }));
  });
});

describe("model choice in the used tier", () => {
  test("best fit in the cut tier", () => {
    const r = choose({
      candidates: [cand("a", "broad", 0.7), cand("b", "broad", 0.9)],
      tier: "broad",
    });
    expect(pick(r)).toEqual({ id: "b", rule: "cut", fit: 0.9 });
  });

  test("cheaper peer on equal fit", () => {
    const r = choose({
      candidates: [cand("a", "broad", 0.8, 6), cand("b", "broad", 0.8, 3)],
      tier: "broad",
    });
    expect(pick(r).id).toBe("b");
  });

  test("given order breaks a full tie", () => {
    const r = choose({
      candidates: [cand("a", "broad", 0.8), cand("b", "broad", 0.8)],
      tier: "broad",
    });
    expect(pick(r).id).toBe("a");
  });

  test("cut gives frontier", () => {
    const r = choose({ candidates: [cand("f", "frontier", 0.8)], tier: "frontier" });
    expect(pick(r)).toMatchObject({ id: "f", rule: "frontier" });
  });

  test("nothing reaches the threshold", () => {
    const r = choose({
      candidates: [cand("a", "broad", 0.3), cand("b", "broad", 0.5)],
      tier: "broad",
    });
    expect(pick(r)).toMatchObject({ id: "b", rule: "below-threshold" });
  });

  test("frontier is not a move target", () => {
    const r = choose({
      candidates: [cand("f", "frontier", 0.9), cand("b", "broad", 0.4)],
      tier: "deep",
    });
    expect(pick(r)).toMatchObject({ id: "b", rule: "tier-down" });
  });
});

describe("avoided model", () => {
  const avoid = ref("a");

  test("reviewer avoids the implementer's model", () => {
    const r = choose({
      candidates: [cand("a", "broad", 0.9), cand("b", "broad", 0.7)],
      tier: "broad",
      avoid,
    });
    expect(pick(r)).toMatchObject({ id: "b", rule: "cut" });
  });

  test("verifier avoids implementer below threshold", () => {
    const r = choose({
      candidates: [cand("a", "broad", 0.9), cand("b", "broad", 0.4)],
      tier: "broad",
      avoid,
    });
    expect(pick(r)).toMatchObject({ id: "b", rule: "below-threshold" });
  });

  test("reviewer keeps the only model", () => {
    const r = choose({ candidates: [cand("a", "broad", 0.9)], tier: "broad", avoid });
    expect(pick(r).id).toBe("a");
  });

  test("reviewer moves to another tier rather than use the implementer's model", () => {
    const r = choose({
      candidates: [cand("a", "broad", 0.8), cand("b", "deep", 0.8)],
      tier: "broad",
      avoid,
    });
    expect(pick(r)).toMatchObject({ id: "b", rule: "tier-up" });
  });

  test("implementer's model is kept when only frontier remains", () => {
    const r = choose({
      candidates: [cand("a", "broad", 0.8), cand("f", "frontier", 0.8)],
      tier: "broad",
      avoid,
    });
    expect(pick(r)).toMatchObject({ id: "a", rule: "cut" });
  });

  test("busy other model is waited for", () => {
    refused(
      choose({
        candidates: [cand("a", "broad", 0.8)],
        busy: [cand("b", "broad", 0.8)],
        tier: "broad",
        avoid,
      }),
    );
  });

  test("a busy implementer's model that is the only one is waited for", () => {
    refused(
      choose({
        candidates: [cand("f", "frontier", 0.8)],
        busy: [cand("a", "broad", 0.8)],
        tier: "broad",
        avoid,
      }),
    );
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
