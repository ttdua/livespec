import { describe, expect, test } from "bun:test";
import { idOf, type ModelRef, type ModelTier } from "@livespec/contracts";
import type { RuleCandidate } from "../../src/rules/candidate.ts";
import {
  fixLoopStep,
  roundFourOffer,
  roundFourShortlist,
  type FixLoopStep,
} from "../../src/rules/fix-loop.ts";

const model = (name: string): ModelRef => ({ agentId: idOf("agent", "test"), modelId: name });

const candidate = (name: string, tier: ModelTier): RuleCandidate => ({
  model: model(name),
  tier,
  scores: {},
});

describe("fixLoopStep", () => {
  test.each<[number, FixLoopStep]>([
    [1, { kind: "new-implementer" }],
    [2, { kind: "resume-implementer" }],
    [3, { kind: "resume-implementer" }],
    [4, { kind: "fresh-implementer" }],
    [5, { kind: "resume-round-four", effort: "max" }],
    [6, { kind: "resume-round-four", effort: "max" }],
  ])("Steps by round %p", (round, step) => {
    expect(fixLoopStep(round)).toEqual(step);
  });

  test("Invalid round", () => {
    expect(() => fixLoopStep(0)).toThrow(RangeError);
    expect(() => fixLoopStep(1.5)).toThrow(RangeError);
  });
});

describe("roundFourOffer", () => {
  test("round four goes to a higher tier", () => {
    const basic = candidate("basic", "basic");
    const broad = candidate("broad", "broad");
    const deep1 = candidate("deep1", "deep");
    const deep2 = candidate("deep2", "deep");
    const offer = roundFourOffer([basic, broad, deep1, deep2], "broad", false);
    expect(offer.candidates).toEqual([deep1, deep2]);
    expect(offer.efforts).toEqual(["low", "medium", "high", "xhigh"]);
  });

  test("round four at the highest allowed tier", () => {
    const broad = candidate("broad", "broad");
    const deep = candidate("deep", "deep");
    const frontier = candidate("frontier", "frontier");
    const offer = roundFourOffer([broad, deep, frontier], "deep", false);
    expect(offer.candidates).toEqual([deep]);
    expect(offer.efforts).toEqual(["xhigh"]);
  });

  test("no frontier model with the switch on", () => {
    const broad = candidate("broad", "broad");
    const deep = candidate("deep", "deep");
    const offer = roundFourOffer([broad, deep], "deep", true);
    expect(offer.candidates).toEqual([deep]);
    expect(offer.efforts).toEqual(["xhigh"]);
  });

  test("empty candidates", () => {
    expect(roundFourOffer([], "basic", true)).toEqual({ candidates: [], efforts: ["xhigh"] });
  });
});

describe("roundFourShortlist", () => {
  test("each candidate lists the efforts shared with the offer, else its own", () => {
    const shared = { ...candidate("shared", "deep"), efforts: ["high", "xhigh"] as const };
    const own = { ...candidate("own", "deep"), efforts: ["low", "high"] as const };
    const unlisted = candidate("unlisted", "deep");
    const shortlist = roundFourShortlist([shared, own, unlisted], "deep", false);
    expect(shortlist.candidates).toEqual([{ ...shared, efforts: ["xhigh"] }, own, unlisted]);
    expect(shortlist.efforts).toEqual(["xhigh"]);
  });
});
