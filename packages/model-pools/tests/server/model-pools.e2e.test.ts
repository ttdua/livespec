import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { idOf, type ModelRef } from "@livespec/contracts";
import {
  InMemoryEventBus,
  ManualClock,
  ManualTimers,
  noopLogger,
  noopTracer,
  SequentialIdGenerator,
} from "@livespec/contracts/fakes";
import type { OutboxTables } from "@livespec/store";
import { createTestStore, type TestStore } from "@livespec/store/testing";
import { fakeAgentCommand } from "../fixtures/paths.ts";
import { createAcpProbe } from "../../src/adapters/acp-probe/index.ts";
import { piModelRegistry } from "../../src/adapters/pi-registry.ts";
import { poolsMigrations } from "../../src/store/migrations.ts";
import { sqlitePoolsRepository } from "../../src/store/pools-repository.ts";
import type { PoolsTables } from "../../src/store/schema.ts";
import { piBuiltinCatalog } from "../../src/adapters/pi-builtin.ts";
import { inMemoryCredentialStore } from "../fakes/credentials.ts";
import { staticModelUsage } from "../fakes/usage.ts";
import { httpProviderModelCatalog } from "../../src/adapters/provider-catalog.ts";
import { createModelPools } from "../../src/server/model-pools.ts";

const PI = idOf("agent", "pi");
const OPUS: ModelRef = { agentId: PI, modelId: "anthropic/claude-opus-5" };
const SONNET: ModelRef = { agentId: PI, modelId: "anthropic/claude-sonnet-5" };

let dir: string;
let store: TestStore<OutboxTables & PoolsTables>;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "pools-e2e-"));
  store = await createTestStore<OutboxTables & PoolsTables>({ modules: [poolsMigrations] });
});
afterEach(async () => {
  await store.dispose();
  await rm(dir, { recursive: true, force: true });
});

describe("model pools end to end", () => {
  test("discovers, edits and limits slots against a fake ACP agent", async () => {
    const scenario = join(dir, "scenario.json");
    await writeFile(
      scenario,
      JSON.stringify({
        models: [
          { id: OPUS.modelId, levels: ["off", "low", "high"] },
          { id: SONNET.modelId, levels: ["low", "medium"] },
        ],
        record: join(dir, "record"),
      }),
    );
    const pools = createModelPools({
      repo: sqlitePoolsRepository(store.db),
      probe: createAcpProbe({ timers: new ManualTimers() }),
      registry: piModelRegistry(),
      limits: async () => ({ totalSessions: 8, shapingSessions: 2 }),
      clock: new ManualClock(new Date("2026-12-01T10:00:00Z")),
      logger: noopLogger,
      tracer: noopTracer,
      bus: new InMemoryEventBus(),
      ids: new SequentialIdGenerator(),
      credentials: inMemoryCredentialStore(),
      catalog: httpProviderModelCatalog(),
      usage: staticModelUsage(),
      builtin: piBuiltinCatalog(),
    });
    const { command, args } = fakeAgentCommand(scenario);
    const added = await pools.addAgent({
      id: "pi",
      command,
      args,
      skillDelivery: "flag",
      sessionLimit: 4,
    });
    expect(added.ok).toBe(true);

    const checked = await pools.checkAgent(PI);
    expect(checked).toMatchObject({ ok: true, value: { ok: true } });
    const models = await pools.listModels(PI);
    expect(models.map((m) => m.ref.modelId).toSorted()).toEqual([OPUS.modelId, SONNET.modelId]);
    expect(models.find((m) => m.ref.modelId === OPUS.modelId)?.breaksCache).toBe(false);
    expect(models.find((m) => m.ref.modelId === SONNET.modelId)?.breaksCache).toBe(true);

    expect((await pools.editModel(OPUS, { enabled: true, tier: "deep", sessionLimit: 1 })).ok).toBe(
      true,
    );
    expect((await pools.editModel(SONNET, { enabled: true, tier: "deep" })).ok).toBe(true);
    expect((await pools.editAgent(PI, { sessionLimit: 2 })).ok).toBe(true);

    const req = (n: string, model: ModelRef) => ({
      sessionId: idOf("session", n),
      model,
      role: "main" as const,
      purpose: "work" as const,
    });
    expect((await pools.slots.acquire(req("s1", OPUS))).ok).toBe(true);
    const second = await pools.slots.acquire(req("s2", OPUS));
    expect(!second.ok && second.error.details).toEqual({ limit: "model" });
    expect((await pools.slots.acquire(req("s3", SONNET))).ok).toBe(true);
    const third = await pools.slots.acquire(req("s4", SONNET));
    expect(!third.ok && third.error.details).toEqual({ limit: "agent" });
  });
});
