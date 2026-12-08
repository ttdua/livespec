import { describe, expect, test } from "bun:test";

describe("@livespec/skills entries", () => {
  test("root entry is importable", async () => {
    expect(await import("@livespec/skills")).toBeDefined();
  });
  test("server entry is importable", async () => {
    expect(await import("@livespec/skills/server")).toBeDefined();
  });
  test("fakes entry is importable", async () => {
    expect(await import("@livespec/skills/fakes")).toBeDefined();
  });
  test("testing entry is importable", async () => {
    expect(await import("@livespec/skills/testing")).toBeDefined();
  });
});
