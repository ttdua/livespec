import { describe, expect, test } from "bun:test";
import { packageJson, readJson } from "./helpers.ts";

describe("@livespec/requests entries", () => {
  test("root entry is importable", async () => {
    expect(await import("@livespec/requests")).toBeDefined();
  });
  test("user entry is importable", async () => {
    expect(await import("@livespec/requests/user")).toBeDefined();
  });
  test("fakes entry is importable", async () => {
    expect(await import("@livespec/requests/fakes")).toBeDefined();
  });
  test("testing entry is importable", async () => {
    expect(await import("@livespec/requests/testing")).toBeDefined();
  });
  test("runtime dependencies are the five allowed", async () => {
    const pkg = await readJson("packages/requests/package.json", packageJson);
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
