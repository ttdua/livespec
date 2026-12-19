import { describe, expect, test } from "bun:test";
import { packageJson, readJson } from "./helpers.ts";

describe("@livespec/scouts entries", () => {
  test("root entry exports the module surface", async () => {
    const mod = await import("@livespec/scouts");
    expect(typeof mod.scoutsMigrations).toBe("object");
    expect(typeof mod.createScoutsService).toBe("function");
    expect(typeof mod.scoutsEffectHandlers).toBe("function");
    expect(typeof mod.scoutSurveyItemSource).toBe("object");
  });
  test("fakes entry is importable", async () => {
    expect(await import("@livespec/scouts/fakes")).toBeDefined();
  });
  test("testing entry is importable", async () => {
    expect(await import("@livespec/scouts/testing")).toBeDefined();
  });
  test("runtime dependencies are the six allowed", async () => {
    const pkg = await readJson("packages/scouts/package.json", packageJson);
    expect(Object.keys(pkg.dependencies ?? {}).toSorted()).toEqual([
      "@livespec/contracts",
      "@livespec/prompts",
      "@livespec/references",
      "@livespec/store",
      "kysely",
      "valibot",
    ]);
    expect(pkg.dependencies?.["kysely"]).toBe("0.29.9");
    expect(pkg.dependencies?.["valibot"]).toBe("1.6.0");
  });
});
