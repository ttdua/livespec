import { describe, expect, test } from "bun:test";
import { usageOf } from "../../src/domain/usage-map.ts";

describe("usageOf", () => {
  test("pi usage is read from its metadata", () => {
    const resp = {
      _meta: {
        piAcp: {
          usage: {
            inputTokens: 150,
            outputTokens: 30,
            cachedReadTokens: 120,
            cachedWriteTokens: 5,
          },
        },
      },
    };
    expect(usageOf("pi-meta", resp)).toEqual({
      input: 150,
      output: 30,
      cacheRead: 120,
      cacheWrite: 5,
    });
  });
  test("default usage is read from the response", () => {
    const resp = { usage: { inputTokens: 7, outputTokens: 2, cachedReadTokens: 1 } };
    expect(usageOf("usage", resp)).toEqual({ input: 7, output: 2, cacheRead: 1, cacheWrite: 0 });
  });
  test("missing fields and shapes count as 0", () => {
    const zero = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
    expect(usageOf("usage", {})).toEqual(zero);
    expect(usageOf("pi-meta", undefined)).toEqual(zero);
    expect(usageOf("pi-meta", { usage: { inputTokens: 5 } })).toEqual(zero);
    expect(usageOf("usage", { usage: { inputTokens: "x", outputTokens: -3 } })).toEqual(zero);
  });
});
