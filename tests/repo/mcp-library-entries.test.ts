import { describe, expect, test } from "bun:test";

describe("@livespec/mcp-library entries", () => {
  test("root entry is importable", async () => {
    expect(await import("@livespec/mcp-library")).toBeDefined();
  });
  test("server entry is importable", async () => {
    expect(await import("@livespec/mcp-library/server")).toBeDefined();
  });
  test("root entry hides the placeholder pattern", async () => {
    expect("PLACEHOLDER" in (await import("@livespec/mcp-library"))).toBe(false);
  });
  test("root entry hides package-internal helpers", async () => {
    const root = await import("@livespec/mcp-library");
    for (const name of [
      "placeholders",
      "substitutePlaceholders",
      "isValidToolName",
      "sanitizeReport",
      "CHECK_OUTCOMES",
    ]) {
      expect(name in root).toBe(false);
    }
  });
  test("server entry hides the repository factory", async () => {
    expect("mcpLibraryRepository" in (await import("@livespec/mcp-library/server"))).toBe(false);
  });
  test("fakes entry is importable", async () => {
    expect(await import("@livespec/mcp-library/fakes")).toBeDefined();
  });
  test("testing entry is importable", async () => {
    expect(await import("@livespec/mcp-library/testing")).toBeDefined();
  });
});
