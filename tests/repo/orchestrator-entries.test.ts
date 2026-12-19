import { Glob } from "bun";
import { describe, expect, test } from "bun:test";
import * as v from "valibot";
import { packageJson, readJson, ROOT } from "./helpers.ts";

describe("@livespec/orchestrator entries", () => {
  test("Entries resolve", async () => {
    expect(await import("@livespec/orchestrator")).toBeDefined();
    expect(await import("@livespec/orchestrator/server")).toBeDefined();
    expect(await import("@livespec/orchestrator/runtime")).toBeDefined();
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

function loadedModules(entry: string): string[] {
  const probe = `await import("${entry}"); console.log(JSON.stringify(Object.keys(require.cache)))`;
  const run = Bun.spawnSync([process.execPath, "-e", probe], { cwd: ROOT });
  expect(run.exitCode).toBe(0);
  return v.parse(v.array(v.string()), JSON.parse(run.stdout.toString()));
}

const PI_MODULES = "/@earendil-works/";

describe("@livespec/orchestrator runtime split", () => {
  test("Server entry does not load pi-durable", () => {
    for (const entry of ["@livespec/orchestrator", "@livespec/orchestrator/server"]) {
      expect(loadedModules(entry).filter((key) => key.includes(PI_MODULES))).toEqual([]);
    }
  });
  test("Runtime entry loads pi-durable (positive control)", () => {
    const loaded = loadedModules("@livespec/orchestrator/runtime");
    expect(loaded.some((key) => key.includes(PI_MODULES))).toBe(true);
  });
  test("Only the composition root imports the runtime", async () => {
    const hits: string[] = [];
    const globs = ["apps/**/*.ts", "apps/**/*.svelte", "packages/**/src/**/*.ts"];
    for (const pattern of globs) {
      for await (const path of new Glob(pattern).scan({ cwd: ROOT })) {
        if (path.includes("node_modules") || path.endsWith(".test.ts")) continue;
        const text = await Bun.file(`${ROOT}/${path}`).text();
        if (text.includes("@livespec/orchestrator/runtime")) hits.push(path);
      }
    }
    expect(hits.length).toBeGreaterThan(0);
    for (const hit of hits) {
      expect(hit.startsWith("apps/web/src/lib/server/composition/")).toBe(true);
    }
  });
});
