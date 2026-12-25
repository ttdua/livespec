import { describe, expect, test } from "bun:test";
import { packageJson, readJson } from "./helpers.ts";

describe("@livespec/shipping entries", () => {
  test("Entries resolve", async () => {
    expect(await import("@livespec/shipping")).toBeDefined();
    expect(await import("@livespec/shipping/fakes")).toBeDefined();
    expect(await import("@livespec/shipping/testing")).toBeDefined();
    const pkg = await readJson("packages/shipping/package.json", packageJson);
    expect(pkg.dependencies).toEqual({
      "@livespec/contracts": "workspace:*",
      "@livespec/store": "workspace:*",
      kysely: "0.29.9",
      valibot: "1.6.0",
    });
  });
});
