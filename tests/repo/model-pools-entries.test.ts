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
  test("fakes entry exports the scripted probe and static registry", async () => {
    const fakes = await import("@livespec/model-pools/fakes");
    expect(typeof fakes.ScriptedAgentProbe).toBe("function");
    expect(typeof fakes.StaticModelRegistry).toBe("function");
  });
  test("server entry exports the ACP probe and pi registry", async () => {
    const server = await import("@livespec/model-pools/server");
    expect(typeof server.createAcpProbe).toBe("function");
    expect(typeof server.piModelRegistry).toBe("function");
  });
  test("server entry exports the slot ledger", async () => {
    const server = await import("@livespec/model-pools/server");
    expect(typeof server.createSlotLedger).toBe("function");
  });
  test("server entry exports the model pools service", async () => {
    const server = await import("@livespec/model-pools/server");
    expect(typeof server.createModelPools).toBe("function");
  });
  test("server and fakes entries export the credential stores", async () => {
    const server = await import("@livespec/model-pools/server");
    const fakes = await import("@livespec/model-pools/fakes");
    expect(typeof server.fileCredentialStore).toBe("function");
    expect(typeof fakes.inMemoryCredentialStore).toBe("function");
  });
  test("server and fakes entries export the provider catalogs", async () => {
    const server = await import("@livespec/model-pools/server");
    const fakes = await import("@livespec/model-pools/fakes");
    expect(typeof server.httpProviderModelCatalog).toBe("function");
    expect(typeof fakes.scriptedProviderCatalog).toBe("function");
  });
  test("server and fakes entries export the builtin catalog and usage adapters", async () => {
    const server = await import("@livespec/model-pools/server");
    const fakes = await import("@livespec/model-pools/fakes");
    expect(typeof server.piBuiltinCatalog).toBe("function");
    expect(typeof fakes.staticBuiltinCatalog).toBe("function");
    expect(typeof fakes.staticModelUsage).toBe("function");
  });
  test("server entry exports the orchestrator model source", async () => {
    const server = await import("@livespec/model-pools/server");
    expect(typeof server.createOrchestratorModelSource).toBe("function");
  });
});
