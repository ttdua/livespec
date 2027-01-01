import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";
import { ROOT, packageJson, readJson } from "./helpers.ts";

describe("@livespec/units entries", () => {
  test("root entry is importable", async () => {
    expect(await import("@livespec/units")).toBeDefined();
  });
  test("fakes entry is importable", async () => {
    expect(await import("@livespec/units/fakes")).toBeDefined();
  });
  test("testing entry is importable", async () => {
    expect(await import("@livespec/units/testing")).toBeDefined();
  });
  test("Entries resolve", async () => {
    expect(Object.keys(await import("@livespec/units/edits")).toSorted()).toEqual([
      "editLines",
      "inferTags",
      "parseEdits",
    ]);
    const built = await Bun.build({
      entrypoints: [resolve(ROOT, "packages/units/src/edits/index.ts")],
      target: "bun",
      metafile: true,
    });
    const inputs = Object.keys(built.metafile?.inputs ?? {});
    expect(inputs.some((p) => p.endsWith("packages/units/src/domain/edits.ts"))).toBe(true);
    expect(inputs.filter((p) => p.includes("node_modules/kysely/"))).toEqual([]);
    expect(inputs.filter((p) => p.includes("packages/store/"))).toEqual([]);
  });
  test("runtime dependencies are the five allowed", async () => {
    const pkg = await readJson("packages/units/package.json", packageJson);
    expect(Object.keys(pkg.dependencies ?? {}).toSorted()).toEqual([
      "@livespec/contracts",
      "@livespec/references",
      "@livespec/store",
      "kysely",
      "valibot",
    ]);
    expect(pkg.dependencies?.["kysely"]).toBe("0.29.9");
    expect(pkg.dependencies?.["valibot"]).toBe("1.6.0");
  });
});
