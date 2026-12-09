import { describe, expect, test } from "bun:test";

describe("@livespec/mcp-library entries", () => {
  test("root entry is importable", async () => {
    expect(await import("@livespec/mcp-library")).toBeDefined();
  });
  test("server entry is importable", async () => {
    expect(await import("@livespec/mcp-library/server")).toBeDefined();
  });
  test("fakes entry is importable", async () => {
    expect(await import("@livespec/mcp-library/fakes")).toBeDefined();
  });
  test("testing entry is importable", async () => {
    expect(await import("@livespec/mcp-library/testing")).toBeDefined();
  });
});
