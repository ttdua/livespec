import { describe, expect, test } from "bun:test";

describe("@livespec/packs entries", () => {
  test("root entry is importable", async () => {
    expect(await import("@livespec/packs")).toBeDefined();
  });
  test("fakes entry is importable", async () => {
    expect(await import("@livespec/packs/fakes")).toBeDefined();
  });
  test("testing entry is importable", async () => {
    expect(await import("@livespec/packs/testing")).toBeDefined();
  });
});
