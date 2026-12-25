import { expect, test } from "bun:test";
import { domainError, err } from "@livespec/contracts";
import {
  InMemoryEventBus,
  ManualClock,
  noopLogger,
  noopTracer,
  SequentialIdGenerator,
} from "@livespec/contracts/fakes";
import {
  InMemoryPoolsRepository,
  inMemoryCredentialStore,
  ScriptedAgentProbe,
  scriptedProviderCatalog,
  StaticModelRegistry,
  staticBuiltinCatalog,
  staticModelUsage,
} from "@livespec/model-pools/fakes";
import { createModelPools, type ModelPools } from "@livespec/model-pools/server";
import type { ProviderForm } from "../../../apps/web/src/lib/features/settings/schemas/orchestrator-provider.schema.ts";
import { saveProvider } from "../../../apps/web/src/lib/features/settings/server/orchestrator-providers.service.ts";

const A = "https://a.example.com/v1";
const B = "https://b.example.com/v1";
const base: ProviderForm = {
  kind: "custom",
  id: "gw",
  name: "Gateway",
  wire: "openai-completions",
  baseUrl: A,
  auth: "api-key",
  keyHeader: "authorization",
  headers: [],
  models: [],
};

const poolsOf = (): ModelPools =>
  createModelPools({
    repo: new InMemoryPoolsRepository(),
    probe: new ScriptedAgentProbe({}),
    registry: new StaticModelRegistry([]),
    limits: async () => ({ totalSessions: 8, shapingSessions: 2 }),
    clock: new ManualClock(new Date("2026-12-01T10:00:00Z")),
    logger: noopLogger,
    tracer: noopTracer,
    bus: new InMemoryEventBus(),
    ids: new SequentialIdGenerator(),
    credentials: inMemoryCredentialStore(),
    catalog: scriptedProviderCatalog({ ok: true, value: [] }),
    usage: staticModelUsage({}),
    builtin: staticBuiltinCatalog([]),
  });

const edit = (pools: ModelPools, change: Partial<ProviderForm>) =>
  saveProvider(pools, { ...base, originalId: "gw", ...change });

async function saved(pools: ModelPools, change: Partial<ProviderForm>): Promise<void> {
  expect((await edit(pools, change)).ok).toBe(true);
}

const keyState = async (pools: ModelPools) => (await pools.listProviders())[0]?.keyState;

/** A provider at origin A with a stored key. */
async function keyed(): Promise<ModelPools> {
  const pools = poolsOf();
  expect((await saveProvider(pools, base)).ok).toBe(true);
  expect((await pools.setProviderKey("gw", "made-up")).ok).toBe(true);
  return pools;
}

/** The same with authentication `none`, which hides the stored key. */
async function hidden(): Promise<ModelPools> {
  const pools = await keyed();
  await saved(pools, { auth: "none" });
  return pools;
}

test("a hidden key is cleared when one save changes the origin and needs a key again", async () => {
  const pools = await hidden();
  await saved(pools, { baseUrl: B });
  expect(await keyState(pools)).toBe("not-set");
});

test("a hidden key is cleared when the origin changes before a key is needed again", async () => {
  const pools = await hidden();
  await saved(pools, { baseUrl: B, auth: "none" });
  await saved(pools, { baseUrl: B });
  expect(await keyState(pools)).toBe("not-set");
});

test("a hidden key stays for the same origin", async () => {
  const pools = await hidden();
  await saved(pools, { baseUrl: "https://a.example.com/v2" });
  expect(await keyState(pools)).toBe("set");
});

test("a visible key is left to the question of the form", async () => {
  const pools = await keyed();
  await saved(pools, { baseUrl: B });
  expect(await keyState(pools)).toBe("set");
});

test("a form refused before the edit clears nothing", async () => {
  const pools = await hidden();
  const twice = [
    { name: "X-Org", value: "a" },
    { name: "x-org", value: "b" },
  ];
  expect((await edit(pools, { baseUrl: B, id: "other" })).ok).toBe(false);
  expect((await edit(pools, { baseUrl: B, headers: twice })).ok).toBe(false);
  expect((await edit(pools, { baseUrl: B, name: "" })).ok).toBe(false);
  await saved(pools, {});
  expect(await keyState(pools)).toBe("set");
});

test("a refused clear refuses the save", async () => {
  const pools = await hidden();
  const refusing: ModelPools = {
    ...pools,
    clearProviderKey: async () => err(domainError("provider-not-found", "x")),
  };
  const result = await edit(refusing, { baseUrl: B });
  expect(!result.ok && result.error).toEqual([
    { path: ["id"], message: "This provider no longer exists.", gone: true },
  ]);
  expect((await pools.listProviders())[0]).toMatchObject({ baseUrl: A, auth: "none" });
});

const CLEARED = { path: [], message: "Any stored key for this provider was cleared." };
const model = { id: "m-1", name: "M 1", contextWindow: 10, maxTokens: 5, reasoning: false };

test("a save refused after the clear says that a stored key was cleared", async () => {
  const pools = await keyed();
  await saved(pools, { auth: "none", models: [model] });
  expect((await pools.addOrchestratorModel("gw/m-1")).ok).toBe(true);
  const inUse = { path: ["id"], message: "Pool models still use this provider: gw/m-1." };
  const sameOrigin = await edit(pools, { auth: "none" });
  expect(!sameOrigin.ok && sameOrigin.error).toEqual([inUse]);
  const moved = await edit(pools, { baseUrl: B });
  expect(!moved.ok && moved.error).toEqual([inUse, CLEARED]);
  await saved(pools, { models: [model] });
  expect(await keyState(pools)).toBe("not-set");
});

test("a provider removed after the clear is answered as gone only", async () => {
  const pools = await hidden();
  const removing: ModelPools = {
    ...pools,
    clearProviderKey: async (id) => {
      const cleared = await pools.clearProviderKey(id);
      await pools.removeProvider(id);
      return cleared;
    },
  };
  const result = await edit(removing, { baseUrl: B });
  expect(!result.ok && result.error).toEqual([
    { path: ["id"], message: "This provider no longer exists.", gone: true },
  ]);
});

test("blank header names show the validator's issue on each row, not a repetition", async () => {
  const blank = { name: "", value: "a" };
  const result = await edit(await keyed(), { headers: [blank, undefined, blank] });
  expect(!result.ok && result.error).toEqual([
    { path: ["headers", "0", "name"], message: "must be an HTTP token" },
    { path: ["headers", "2", "name"], message: "must be an HTTP token" },
  ]);
});

test("a repeated header does not hide the other issues", async () => {
  const headers = ["X-Org", "x-org"].map((name) => ({ name, value: "a" }));
  const result = await edit(await keyed(), { headers, baseUrl: "a.example.com" });
  expect(!result.ok && result.error).toEqual([
    { path: ["headers", "1", "name"], message: "is declared twice" },
    { path: ["baseUrl"], message: "must be an absolute http or https URL" },
  ]);
});

test("a second model row without a name is refused on its name field", async () => {
  const pools = poolsOf();
  const result = await saveProvider(pools, {
    ...base,
    models: [model, { ...model, id: "m-2", name: "" }],
  });
  expect(!result.ok && result.error.map((issue) => issue.path)).toEqual([["models", "1", "name"]]);
  expect(await pools.listProviders()).toEqual([]);
});
