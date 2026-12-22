import { describe, expect, test } from "bun:test";
import { MODE_TARGETS } from "@livespec/decider";
import {
  BATCH_CONTEXT_MAX_TRIGGERS,
  TRIGGER_TEXT_MAX_CHARS,
  decodeDeciderContext,
  encodeDeciderContext,
} from "../../src/domain/context.ts";

const EMPTY = {
  targetMix: { basic: 0, broad: 0, deep: 0, frontierCap: 0 },
  riskSignals: [],
  reviewerIndependence: false,
  triggers: [],
};
const MIX = '"targetMix":{"basic":1,"broad":1,"deep":1,"frontierCap":1}';

describe("decider context", () => {
  test("round-trips", () => {
    const c = {
      targetMix: MODE_TARGETS.standard,
      riskSignals: ["migration", "auth"],
      reviewerIndependence: false,
      triggers: [],
    };
    expect(decodeDeciderContext(encodeDeciderContext(c))).toEqual(c);
  });

  test("round-trips triggers", () => {
    const triggers = [{ kind: "chat" as const, text: "security fix" }];
    const c = {
      targetMix: MODE_TARGETS.standard,
      riskSignals: [],
      reviewerIndependence: false,
      triggers,
    };
    expect(decodeDeciderContext(encodeDeciderContext(c)).triggers).toEqual(triggers);
  });

  test("text is cut to the max chars", () => {
    const c = {
      targetMix: MODE_TARGETS.standard,
      riskSignals: [],
      reviewerIndependence: false,
      triggers: [{ kind: "chat" as const, text: "x".repeat(5000) }],
    };
    const [t] = decodeDeciderContext(encodeDeciderContext(c)).triggers;
    expect(t?.text).toHaveLength(TRIGGER_TEXT_MAX_CHARS);
  });

  test("keeps the latest triggers in order when over the max count", () => {
    const triggers = Array.from({ length: 25 }, (_, i) => ({
      kind: "chat" as const,
      text: `t${i}`,
    }));
    const c = {
      targetMix: MODE_TARGETS.standard,
      riskSignals: [],
      reviewerIndependence: false,
      triggers,
    };
    const out = decodeDeciderContext(encodeDeciderContext(c)).triggers;
    expect(out).toHaveLength(BATCH_CONTEXT_MAX_TRIGGERS);
    expect(out[0]?.text).toBe("t5");
    expect(out.at(-1)?.text).toBe("t24");
  });

  test("no triggers key gives none", () => {
    expect(decodeDeciderContext(`{${MIX},"riskSignals":[]}`).triggers).toEqual([]);
  });

  test.each([
    `{${MIX},"riskSignals":["a"],"triggers":1}`,
    `{${MIX},"riskSignals":["a"],"triggers":[{"kind":"nope","text":"x"}]}`,
    `{${MIX},"riskSignals":["a"],"triggers":[{"kind":"chat","text":1}]}`,
  ])("malformed triggers give none, mix and risk kept: %p", (raw) => {
    const c = decodeDeciderContext(raw);
    expect(c.triggers).toEqual([]);
    expect(c.riskSignals).toEqual(["a"]);
    expect(c.targetMix).toEqual({ basic: 1, broad: 1, deep: 1, frontierCap: 1 });
  });

  test("round-trips reviewerIndependence on", () => {
    const c = {
      targetMix: MODE_TARGETS.standard,
      riskSignals: ["auth"],
      reviewerIndependence: true,
      triggers: [],
    };
    expect(decodeDeciderContext(encodeDeciderContext(c))).toEqual(c);
  });

  test("a context from before the setting keeps its mix and reads independence as off", () => {
    const raw = JSON.stringify({ targetMix: MODE_TARGETS.standard, riskSignals: ["auth"] });
    expect(decodeDeciderContext(raw)).toEqual({
      targetMix: MODE_TARGETS.standard,
      riskSignals: ["auth"],
      reviewerIndependence: false,
      triggers: [],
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
      triggers: [],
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
