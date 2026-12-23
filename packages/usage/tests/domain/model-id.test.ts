import { describe, expect, test } from "bun:test";
import { parseModelId } from "../../src/domain/model-id.ts";

describe("parseModelId", () => {
  test("splits provider and model", () => {
    expect(parseModelId("anthropic/claude-x")).toEqual({
      provider: "anthropic",
      model: "claude-x",
    });
  });
  test("splits at the first slash only", () => {
    expect(parseModelId("a/b/c")).toEqual({ provider: "a", model: "b/c" });
  });
  test("bare id has no provider", () => {
    const parts = parseModelId("gpt-y");
    expect(parts).toEqual({ model: "gpt-y" });
    expect(parts.provider).toBeUndefined();
  });
});
