import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { testAppConfig } from "@livespec/config/testing";
import { idOf } from "@livespec/contracts";
import type { Scope } from "@livespec/di";
import { InMemoryKeychain } from "@livespec/mcp-library/fakes";
import {
  devFixtureAdapters,
  fixtureHandles,
} from "../../../apps/web/src/lib/features/dev-fixture/server/handles.ts";
import { resetStoredFixture } from "../../../apps/web/src/lib/features/dev-fixture/server/pools-reset.ts";
import {
  poolsSeedPorts,
  scorePoolModelOn,
  seedPoolsOn,
} from "../../../apps/web/src/lib/features/dev-fixture/server/pools-seed.ts";
import { settingsSeedPorts } from "../../../apps/web/src/lib/features/dev-fixture/server/settings-ports.ts";
import { seedSettingsScenario } from "../../../apps/web/src/lib/features/dev-fixture/server/settings-seed.ts";
import { seedTimelineScenario } from "../../../apps/web/src/lib/features/dev-fixture/server/timeline-seed.ts";
import { timelineSeedPorts } from "../../../apps/web/src/lib/features/dev-fixture/server/timeline-seed-ports.ts";
import {
  resetAppScopeForTest,
  setDevComposer,
} from "../../../apps/web/src/lib/server/composition/app-scope.ts";
import { composeApp } from "../../../apps/web/src/lib/server/composition/compose.ts";
import {
  AppSettingsToken,
  DeciderListToken,
  McpOriginToken,
  ModelPoolsToken,
  PoolsStampsToken,
  StoreToken,
} from "../../../apps/web/src/lib/server/composition/tokens.ts";

let dir = "";
let app: Scope;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "livespec-pools-seed-"));
  const {
    forge,
    forgeFactories,
    git,
    clock,
    environment,
    modelRegistry,
    wrapProjects,
    holderSources,
    referenceSources,
    ...ui
  } = devFixtureAdapters({ LIVESPEC_DEV_FIXTURE: "1", LIVESPEC_DATA_DIR: dir });
  const input = { argv: [], env: {}, platform: process.platform, home: "/home/u" };
  app = await composeApp(
    testAppConfig({ dataDir: dir, storage: { databasePath: join(dir, "livespec.db") } }),
    {
      input,
      home: input.home,
      env: {},
      keychain: new InMemoryKeychain(),
      ui,
      forge: forge!,
      forgeFactories: forgeFactories!,
      git: git!,
      clock: clock!,
      environment: environment!,
      modelRegistry: modelRegistry!,
      wrapProjects: wrapProjects!,
      holderSources: holderSources!,
      referenceSources: referenceSources!,
    },
  );
  setDevComposer(async () => app);
  app.resolve(McpOriginToken).set("http://127.0.0.1:4399");
});
afterAll(async () => {
  resetAppScopeForTest();
  await app.dispose();
  await Bun.$`chmod -R u+w ${dir}`.quiet().nothrow();
  await rm(dir, { recursive: true, force: true });
});
const reset = () => resetStoredFixture(app, fixtureHandles());
beforeEach(reset);

const pools = () => app.resolve(ModelPoolsToken);
const seed = (input: Parameters<typeof seedPoolsOn>[1]) =>
  seedPoolsOn(poolsSeedPorts(app, fixtureHandles()), input);

const DECIDER = {
  id: "jev",
  url: "https://api.typesafe.ai/v1/systemone",
  model: "jev-latest",
  keyEnv: "TYPESAFE_API_KEY",
  timeoutMs: 1500,
};

async function agent(id: string) {
  const found = (await pools().listAgents()).find((a) => a.id === id);
  if (found === undefined) throw new Error(`no runtime ${id}`);
  return found;
}

const modelIds = async (id: string) =>
  (await pools().listModels(idOf("agent", id))).map((m) => m.ref.modelId);

async function model(agentId: string, modelId: string) {
  const found = (await pools().listModels(idOf("agent", agentId))).find(
    (m) => m.ref.modelId === modelId,
  );
  if (found === undefined) throw new Error(`no model ${agentId}/${modelId}`);
  return found;
}

describe("seedPools", () => {
  test("Journeys need no agent installed", async () => {
    await seed({ runtimes: [{ id: "pi", command: "pi-acp", checks: 0 }] });
    const checked = await pools().checkAgent(idOf("agent", "pi"));
    expect(checked.ok && checked.value.ok).toBe(true);
    expect(await modelIds("pi")).toEqual(["model-a", "model-b"]);
  });

  test("runtimes are checked as often as asked, once by default", async () => {
    await seed({
      runtimes: [
        { id: "pi", command: "pi-acp", extraModels: 1 },
        { id: "parked", command: "pi-acp", off: true },
        { id: "fresh", command: "pi-acp", checks: 0 },
        { id: "flaky", command: "flaky-acp", checks: 1 },
        { id: "decay", command: "decay-acp", checks: 2 },
      ],
    });
    expect((await agent("pi")).lastCheck?.ok).toBe(true);
    expect((await agent("pi")).enabled).toBe(true);
    expect(await modelIds("pi")).toEqual(["extra-1", "model-a", "model-b"]);
    expect((await agent("parked")).enabled).toBe(false);
    expect((await agent("fresh")).lastCheck).toBeUndefined();
    expect((await agent("flaky")).lastCheck?.ok).toBe(false);
    expect((await agent("decay")).lastCheck?.ok).toBe(false);
    expect(await modelIds("decay")).toEqual(["model-a", "model-b"]);
  });

  test("models are enabled and scored, unscored tags at 0.5", async () => {
    await seed({
      runtimes: [{ id: "pi", command: "pi-acp" }],
      models: [
        {
          agentId: "pi",
          modelId: "model-a",
          enabled: true,
          scoring: { tier: "broad", backend: 0.3 },
        },
      ],
    });
    const seeded = await model("pi", "model-a");
    expect(seeded).toMatchObject({
      enabled: true,
      tier: "broad",
      tierSource: "decider",
      scoresSource: "decider",
    });
    expect(seeded.scores).toMatchObject({ backend: 0.3, planning: 0.5, speed: 0.5 });
    await scorePoolModelOn(pools(), { agentId: "pi", modelId: "model-a", tier: "deep" });
    const rescored = await model("pi", "model-a");
    expect(rescored.tier).toBe("deep");
    expect(rescored.scores?.backend).toBe(0.5);
  });

  test("providers, known models and the catalog", async () => {
    await seed({
      knownModels: ["anthropic/claude-opus-5"],
      providers: [
        { id: "anthropic", models: ["claude-sonnet-5"] },
        { id: "gateway", baseUrl: "https://gw.example.com/v1", models: ["m-1"], key: true },
      ],
      catalog: [{ id: "m-2", name: "Model 2", contextWindow: 64000 }],
    });
    const listed = await pools().listProviders();
    expect(listed.map((p) => [p.id, p.kind, p.keyState])).toEqual([
      ["anthropic", "builtin", "not-set"],
      ["gateway", "custom", "set"],
    ]);
    expect(listed.flatMap((p) => p.poolModels.map((m) => m.ref.modelId))).toEqual([
      "anthropic/claude-sonnet-5",
      "gateway/m-1",
    ]);
    expect(listed[1]).toMatchObject({ baseUrl: "https://gw.example.com/v1" });
    expect((await pools().addOrchestratorModel("anthropic/claude-opus-5")).ok).toBe(true);
    const found = await pools().discoverProviderModels("gateway");
    expect(found).toEqual({
      ok: true,
      value: [{ id: "m-2", name: "Model 2", contextWindow: 64000 }],
    });
  });

  test("deciders and the strategy", async () => {
    await seed({ deciders: [DECIDER], strategy: "round-robin" });
    const listed = await app.resolve(DeciderListToken).listDeciders();
    expect(listed.strategy).toBe("round-robin");
    expect(listed.entries).toMatchObject([{ ...DECIDER, enabled: true }]);
  });

  test("a refused seed throws", async () => {
    await seed({ runtimes: [{ id: "pi", command: "pi-acp" }] });
    let refusal = "";
    await seed({ runtimes: [{ id: "pi", command: "pi-acp" }] }).catch((error: unknown) => {
      refusal = String(error);
    });
    expect(refusal).toContain("seedPools: runtime pi");
  });
});

const rows = async (table: "pool_models" | "pool_agents" | "decider_entries") =>
  app.resolve(StoreToken).selectFrom(table).selectAll().execute();

describe("resetStoredFixture", () => {
  test("Reset empties the pools", async () => {
    await seedSettingsScenario(settingsSeedPorts(app));
    await pools().checkAgent(idOf("agent", "pi"));
    await seedTimelineScenario(timelineSeedPorts(app, fixtureHandles()), "running");
    await pools().checkAgent(idOf("agent", "fixture-agent"));
    await seed({
      runtimes: [{ id: "flaky", command: "flaky-acp" }],
      deciders: [DECIDER],
      strategy: "random",
      catalog: [{ id: "m-2", name: "Model 2" }],
    });
    const settings = app.resolve(AppSettingsToken);
    const changed = await settings.change((await settings.get()).version, {
      reviewerIndependence: true,
    });
    expect(changed.ok).toBe(true);
    expect((await rows("pool_models")).length).toBeGreaterThan(0);

    await reset();

    expect(await rows("pool_models")).toEqual([]);
    expect(await rows("pool_agents")).toEqual([]);
    expect(await rows("decider_entries")).toEqual([]);
    const db = app.resolve(StoreToken);
    expect(await db.selectFrom("decider_settings").selectAll().execute()).toEqual([]);
    expect(await db.selectFrom("runtime_tool_reports").selectAll().execute()).toEqual([]);
    expect((await app.resolve(DeciderListToken).listDeciders()).strategy).toBe("ordered");
    expect((await settings.get()).value.reviewerIndependence).toBe(false);

    // the probe counts from the start again
    await seed({ runtimes: [{ id: "flaky", command: "flaky-acp" }] });
    expect((await agent("flaky")).lastCheck?.ok).toBe(false);
  });

  test("an open page reads the worker pool again after the reset", async () => {
    await seed({ runtimes: [{ id: "pi", command: "pi-acp" }] });
    const stamps = app.resolve(PoolsStampsToken);
    const before = stamps.stamp("worker");
    await reset();
    expect(stamps.stamp("worker")).not.toBe(before);
  });
});
