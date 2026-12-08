import { describe, expect, test } from "bun:test";

describe("@livespec/mcp entries", () => {
  test("root entry is importable", async () => {
    expect(await import("@livespec/mcp")).toBeDefined();
  });
  test("server entry is importable", async () => {
    expect(await import("@livespec/mcp/server")).toBeDefined();
  });
  test("testing entry is importable", async () => {
    expect(await import("@livespec/mcp/testing")).toBeDefined();
  });
});
