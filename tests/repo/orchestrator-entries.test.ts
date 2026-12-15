import { describe, expect, test } from "bun:test";
import { packageJson, readJson } from "./helpers.ts";

describe("@livespec/orchestrator entries", () => {
  test("Entries resolve", async () => {
    expect(await import("@livespec/orchestrator")).toBeDefined();
    expect(await import("@livespec/orchestrator/server")).toBeDefined();
    expect(await import("@livespec/orchestrator/testing")).toBeDefined();
  });
  test("runtime dependencies are the allowed ones", async () => {
    const pkg = await readJson("packages/orchestrator/package.json", packageJson);
    expect(Object.keys(pkg.dependencies ?? {}).toSorted()).toEqual([
      "@earendil-works/chord",
      "@earendil-works/pi-ai",
      "@earendil-works/pi-durable",
      "@earendil-works/pi-schema",
      "@livespec/changes",
      "@livespec/contracts",
      "@livespec/inputs",
      "@livespec/mcp",
      "@livespec/prompts",
      "@livespec/references",
      "@livespec/requests",
      "@livespec/shapings",
      "@livespec/store",
      "kysely",
      "valibot",
    ]);
    expect(pkg.dependencies?.["kysely"]).toBe("0.29.9");
    expect(pkg.dependencies?.["valibot"]).toBe("1.6.0");
    for (const name of ["chord", "pi-ai", "pi-durable", "pi-schema"]) {
      expect(pkg.dependencies?.[`@earendil-works/${name}`]).toBe("1.8.0");
    }
  });
});
