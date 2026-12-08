import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import type { OutboxTables } from "@livespec/store";
import { createTestStore, type TestStore } from "@livespec/store/testing";
import {
  poolsRepositoryContract,
  agentOf,
  CLAUDE,
  modelOf,
} from "../testing/repository-contract.ts";
import { poolsMigrations } from "./migrations.ts";
import { sqlitePoolsRepository } from "./pools-repository.ts";
import type { PoolsTables } from "./schema.ts";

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
