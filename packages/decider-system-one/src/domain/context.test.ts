import { describe, expect, test } from "bun:test";
import { MODE_TARGETS } from "@livespec/decider";
import { decodeDeciderContext, encodeDeciderContext } from "./context.ts";

const EMPTY = { targetMix: { basic: 0, broad: 0, deep: 0, frontierCap: 0 }, riskSignals: [] };

describe("decider context", () => {
  test("round-trips", () => {
    const c = { targetMix: MODE_TARGETS.standard, riskSignals: ["payments", "auth"] };
    expect(decodeDeciderContext(encodeDeciderContext(c))).toEqual(c);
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
