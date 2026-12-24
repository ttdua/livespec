import { describe, expect, test } from "bun:test";
import { packageJson, readJson } from "./helpers.ts";

describe("@livespec/forge-items entries", () => {
  test("root entry exports the module surface", async () => {
    const mod = await import("@livespec/forge-items");
    expect(typeof mod.forgeItemsMigrations).toBe("object");
    expect(typeof mod.createForgeItemsService).toBe("function");
    expect(typeof mod.forgeItemSource).toBe("object");
  });
  test("testing entry is importable", async () => {
    const mod = await import("@livespec/forge-items/testing");
    expect(typeof mod.FakeForgeItemsForge).toBe("function");
  });
  test("runtime dependencies are the four allowed", async () => {
    const pkg = await readJson("packages/forge-items/package.json", packageJson);
    expect(Object.keys(pkg.dependencies ?? {}).toSorted()).toEqual([
      "@livespec/contracts",
      "@livespec/references",
      "@livespec/store",
      "kysely",
    ]);
    expect(pkg.dependencies?.["kysely"]).toBe("0.29.9");
  });
});
