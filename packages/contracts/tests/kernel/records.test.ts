import { describe, expect, test } from "bun:test";
import { idOf } from "../../src/kernel/ids.ts";
import { ZERO_USAGE, addUsage, sameModel } from "../../src/kernel/records.ts";

describe("addUsage", () => {
  test("adds field by field", () => {
    expect(
      addUsage(
        { input: 1, output: 2, cacheRead: 3, cacheWrite: 4 },
        { input: 10, output: 20, cacheRead: 30, cacheWrite: 40 },
      ),
    ).toEqual({ input: 11, output: 22, cacheRead: 33, cacheWrite: 44 });
  });

  test("zero is the identity", () => {
    const u = { input: 1, output: 2, cacheRead: 3, cacheWrite: 4 };
    expect(addUsage(ZERO_USAGE, u)).toEqual(u);
  });
});

describe("sameModel", () => {
  const a = { agentId: idOf("agent", "claude"), modelId: "m1" };
  test("equal pairs match", () => {
    expect(sameModel(a, { ...a })).toBe(true);
  });
  test("differing agent or model do not", () => {
    expect(sameModel(a, { ...a, agentId: idOf("agent", "pi") })).toBe(false);
    expect(sameModel(a, { ...a, modelId: "m2" })).toBe(false);
  });
});
