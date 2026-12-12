import { Glob } from "bun";
import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";
import { ROOT } from "./helpers.ts";

const SRC = "packages/changes/src/";

describe("@livespec/changes entries", () => {
  test("root entry is importable", async () => {
    expect(await import("@livespec/changes")).toBeDefined();
  });
  test("fakes entry is importable", async () => {
    expect(await import("@livespec/changes/fakes")).toBeDefined();
  });
  test("testing entry is importable", async () => {
    expect(await import("@livespec/changes/testing")).toBeDefined();
  });
  test("runtime dependencies are the three allowed", async () => {
    const pkg = await Bun.file(resolve(ROOT, "packages/changes/package.json")).json();
    expect(Object.keys(pkg.dependencies).toSorted()).toEqual([
      "@livespec/contracts",
      "@livespec/store",
      "kysely",
    ]);
    expect(pkg.dependencies.kysely).toBe("0.29.9");
    expect(pkg.devDependencies).toEqual({ "@livespec/packs": "workspace:*" });
  });
  test("no source outside tests imports @livespec/packs", async () => {
    const offenders: string[] = [];
    for await (const path of new Glob(`${SRC}**/*.ts`).scan({ cwd: ROOT })) {
      if (path.endsWith(".test.ts")) continue;
      const text = await Bun.file(resolve(ROOT, path)).text();
      if (/["']@livespec\/packs/.test(text)) offenders.push(path);
    }
    expect(offenders).toEqual([]);
  });
});
