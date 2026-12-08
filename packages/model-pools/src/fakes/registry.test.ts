import { describe, expect, test } from "bun:test";
import { StaticModelRegistry } from "./registry.ts";

describe("StaticModelRegistry", () => {
  const registry = new StaticModelRegistry([
    { provider: "anthropic", id: "claude-opus-5", supportsMidConvoEffort: true },
    { provider: "openrouter", id: "meta/llama-4:free" },
  ]);

  test("looks up provider/id", () => {
    expect(registry.lookup("anthropic/claude-opus-5")?.supportsMidConvoEffort).toBe(true);
    expect(registry.lookup("acme/none")).toBeUndefined();
  });

  test("splits on the first slash only", () => {
    expect(registry.lookup("openrouter/meta/llama-4:free")?.provider).toBe("openrouter");
  });
});
