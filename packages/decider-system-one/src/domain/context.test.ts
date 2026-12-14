import { describe, expect, test } from "bun:test";
import { MODE_TARGETS } from "@livespec/decider";
import { decodeDeciderContext, encodeDeciderContext } from "./context.ts";

const EMPTY = {
  targetMix: { basic: 0, broad: 0, deep: 0, frontierCap: 0 },
  riskSignals: [],
  reviewerIndependence: false,
};

describe("decider context", () => {
  test("round-trips", () => {
    const c = {
      targetMix: MODE_TARGETS.standard,
      riskSignals: ["payments", "auth"],
      reviewerIndependence: false,
    };
    expect(decodeDeciderContext(encodeDeciderContext(c))).toEqual(c);
  });

  test("round-trips reviewerIndependence on", () => {
    const c = {
      targetMix: MODE_TARGETS.standard,
      riskSignals: ["auth"],
      reviewerIndependence: true,
    };
    expect(decodeDeciderContext(encodeDeciderContext(c))).toEqual(c);
  });

  test("a context from before the setting keeps its mix and reads independence as off", () => {
    const raw = JSON.stringify({ targetMix: MODE_TARGETS.standard, riskSignals: ["auth"] });
    expect(decodeDeciderContext(raw)).toEqual({
      targetMix: MODE_TARGETS.standard,
      riskSignals: ["auth"],
      reviewerIndependence: false,
    });
  });

  test("a non-boolean reviewerIndependence reads as off and keeps the mix", () => {
    const raw = JSON.stringify({
      targetMix: MODE_TARGETS.standard,
      riskSignals: ["auth"],
      reviewerIndependence: "yes",
    });
    expect(decodeDeciderContext(raw)).toEqual({
      targetMix: MODE_TARGETS.standard,
      riskSignals: ["auth"],
      reviewerIndependence: false,
    });
  });

  test.each([
    undefined,
    "",
    "not json",
    "null",
    "[]",
    '{"targetMix":1,"riskSignals":[]}',
    '{"targetMix":{"basic":1},"riskSignals":[]}',
    '{"targetMix":{"basic":1,"broad":1,"deep":1,"frontierCap":1},"riskSignals":[1]}',
    '{"targetMix":{"basic":1,"broad":1,"deep":1,"frontierCap":1}}',
  ])("malformed %p gives empty context", (raw) => {
    expect(decodeDeciderContext(raw)).toEqual(EMPTY);
  });
});
