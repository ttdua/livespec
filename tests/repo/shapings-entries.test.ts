import { Glob } from "bun";
import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";
import { ROOT, packageJson, readJson } from "./helpers.ts";

const SRC = "packages/shapings/src/";
const FORBIDDEN = ["packs", "changes", "projects", "mcp", "di"];

describe("@livespec/shapings entries", () => {
  test("root entry is importable", async () => {
    expect(await import("@livespec/shapings")).toBeDefined();
  });
  test("fakes entry is importable", async () => {
    expect(await import("@livespec/shapings/fakes")).toBeDefined();
  });
  test("testing entry is importable", async () => {
    expect(await import("@livespec/shapings/testing")).toBeDefined();
  });
  test("runtime dependencies are the three allowed", async () => {
    const pkg = await readJson("packages/shapings/package.json", packageJson);
    expect(Object.keys(pkg.dependencies ?? {}).toSorted()).toEqual([
      "@livespec/contracts",
      "@livespec/store",
      "kysely",
    ]);
    expect(pkg.dependencies?.["kysely"]).toBe("0.29.9");
    expect(pkg.devDependencies).toEqual({ "@livespec/packs": "workspace:*" });
  });
  test("no non-test source imports a forbidden package", async () => {
    const offenders: string[] = [];
    const re = new RegExp(`["']@livespec/(${FORBIDDEN.join("|")})(["'/])`);
    for await (const path of new Glob(`${SRC}**/*.ts`).scan({ cwd: ROOT })) {
      if (path.endsWith(".test.ts")) continue;
      const text = await Bun.file(resolve(ROOT, path)).text();
      if (re.test(text)) offenders.push(path);
    }
    expect(offenders).toEqual([]);
  });
});
