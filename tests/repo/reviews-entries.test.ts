import { describe, expect, test } from "bun:test";
import { packageJson, readJson } from "./helpers.ts";

describe("@livespec/reviews entries", () => {
  test("root entry is importable", async () => {
    expect(await import("@livespec/reviews")).toBeDefined();
  });
  test("fakes entry is importable", async () => {
    expect(await import("@livespec/reviews/fakes")).toBeDefined();
  });
  test("testing entry is importable", async () => {
    expect(await import("@livespec/reviews/testing")).toBeDefined();
  });
  test("runtime dependencies are the five allowed", async () => {
    const pkg = await readJson("packages/reviews/package.json", packageJson);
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
