import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import type { OutboxTables } from "@livespec/store";
import { createTestStore, type TestStore } from "@livespec/store/testing";
import {
  poolsRepositoryContract,
  agentOf,
  CLAUDE,
  modelOf,
  orchestratorOf,
} from "../testing/repository-contract.ts";
import { poolsMigrations } from "../../src/store/migrations.ts";
import { sqlitePoolsRepository } from "../../src/store/pools-repository.ts";
import type { PoolsTables } from "../../src/store/schema.ts";

type Db = OutboxTables & PoolsTables;

poolsRepositoryContract(async () => {
  const store = await createTestStore<Db>({ modules: [poolsMigrations] });
  return { repo: sqlitePoolsRepository(store.db), dispose: () => store.dispose() };
});

describe("sqlite pools repository specifics", () => {
  let store: TestStore<Db>;
  beforeEach(async () => {
    store = await createTestStore<Db>({ modules: [poolsMigrations] });
  });
  afterEach(() => store.dispose());

  const overwriteModelData = (data: unknown) =>
    store.db
      .updateTable("pool_models")
      .set({ data: JSON.stringify(data) })
      .where("agent_id", "=", CLAUDE)
      .execute();

  const validData = { enabled: false, available: true, thinkingLevels: ["low"], cost: {} };

  async function seed() {
    const repo = sqlitePoolsRepository(store.db);
    await repo.insertAgent(agentOf(CLAUDE));
    await repo.saveModels([modelOf(CLAUDE, "openrouter/meta/llama-4:free")]);
    return repo;
  }

  test("a duplicate row written outside the repository maps to model-exists", async () => {
    const repo = sqlitePoolsRepository(store.db);
    await store.db
      .insertInto("pool_orchestrator_models")
      .values({ model_id: "anthropic/claude-opus-5", notes: "raw" })
      .execute();
    const result = await repo.insertOrchestrator(orchestratorOf("anthropic/claude-opus-5"));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("model-exists");
  });

  test("a duplicate agent row written outside the repository maps to agent-exists", async () => {
    const repo = sqlitePoolsRepository(store.db);
    await store.db
      .insertInto("pool_agents")
      .values({
        id: CLAUDE,
        command: "raw",
        args: "[]",
        skill_delivery: "flag",
        session_limit: 1,
        enabled: 1,
        last_check: null,
      })
      .execute();
    const result = await repo.insertAgent(agentOf(CLAUDE));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("agent-exists");
  });

  test("a corrupt stored provider row makes the read throw naming the provider", async () => {
    const repo = sqlitePoolsRepository(store.db);
    await store.db
      .insertInto("pool_orchestrator_providers")
      .values({ id: "broken", data: JSON.stringify({ kind: "custom", wire: "carrier-pigeon" }) })
      .execute();
    await expect(repo.listProviders()).rejects.toThrow("corrupt provider broken");
    await expect(repo.findProvider("broken")).rejects.toThrow("corrupt provider broken");
  });

  test("a tier outside the domain value set makes the read throw naming pi and the model", async () => {
    const repo = await seed();
    await overwriteModelData({ ...validData, tier: "huge" });
    await expect(repo.listModels(CLAUDE)).rejects.toThrow(
      /claude-code.*openrouter\/meta\/llama-4:free/,
    );
  });

  test("a score outside 0..1 makes the read throw", async () => {
    const repo = await seed();
    await overwriteModelData({ ...validData, scores: { investigation: 2 } });
    await expect(
      repo.findModel({ agentId: CLAUDE, modelId: "openrouter/meta/llama-4:free" }),
    ).rejects.toThrow(/openrouter\/meta\/llama-4:free/);
  });

  test("a breaksCacheSource outside the domain value set makes the read throw", async () => {
    const repo = await seed();
    await overwriteModelData({ ...validData, breaksCache: true, breaksCacheSource: "guess" });
    await expect(repo.listModels()).rejects.toThrow(/openrouter\/meta\/llama-4:free/);
  });

  test("a skill delivery outside the domain value set makes listAgents throw naming the agent", async () => {
    const repo = await seed();
    await store.db
      .updateTable("pool_agents")
      .set({ skill_delivery: "copy" })
      .where("id", "=", CLAUDE)
      .execute();
    await expect(repo.listAgents()).rejects.toThrow(/claude-code/);
  });
});
