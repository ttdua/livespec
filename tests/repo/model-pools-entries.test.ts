import { describe, expect, test } from "bun:test";

// Later tasks add assertions for the exports of each entry.
describe("@livespec/model-pools entries", () => {
  test("root entry is importable", async () => {
    expect(await import("@livespec/model-pools")).toBeDefined();
  });
  test("server entry is importable", async () => {
    expect(await import("@livespec/model-pools/server")).toBeDefined();
  });
  test("fakes entry is importable", async () => {
    expect(await import("@livespec/model-pools/fakes")).toBeDefined();
  });
  test("testing entry is importable", async () => {
    expect(await import("@livespec/model-pools/testing")).toBeDefined();
  });
  test("fakes entry exports the in-memory pools repository", async () => {
    const fakes = await import("@livespec/model-pools/fakes");
    expect(typeof fakes.InMemoryPoolsRepository).toBe("function");
  });
  test("testing entry exports the pools repository contract", async () => {
    const testing = await import("@livespec/model-pools/testing");
    expect(typeof testing.poolsRepositoryContract).toBe("function");
  });
});
