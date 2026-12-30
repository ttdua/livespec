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
  test("Shaping agent tools and their fakes resolve", async () => {
    expect(typeof (await import("@livespec/mcp")).createShapingAgentTools).toBe("function");
    const testing = await import("@livespec/mcp/testing");
    expect(typeof testing.createInMemoryShapingAgentPorts).toBe("function");
  });
  test("Main agent tools and their fakes resolve", async () => {
    expect(typeof (await import("@livespec/mcp")).createMainAgentTools).toBe("function");
    const testing = await import("@livespec/mcp/testing");
    expect(typeof testing.createInMemoryMainAgentPorts).toBe("function");
  });
  test("Scout tools and their fakes resolve", async () => {
    expect(typeof (await import("@livespec/mcp")).createScoutTools).toBe("function");
    const testing = await import("@livespec/mcp/testing");
    expect(typeof testing.createInMemoryScoutAgentPorts).toBe("function");
  });
});
