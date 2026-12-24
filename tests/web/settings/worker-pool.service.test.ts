import { describe, expect, test } from "bun:test";
import {
  domainError,
  err,
  idOf,
  ok,
  type Logger,
  type ModelRef,
  type ModelScoring,
} from "@livespec/contracts";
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
import { createModelPools, type AgentProbe, type ModelPools } from "@livespec/model-pools/server";
import type { KnownRuntime } from "@livespec/session-pool";
import { uniformScores } from "../../../packages/model-pools/tests/fakes/scores.ts";
import {
  agentOf,
  modelOf,
} from "../../../packages/model-pools/tests/testing/repository-contract.ts";
import { SCORED_TAGS } from "../../../apps/web/src/lib/features/settings/domain/worker-pool.ts";
import type {
  ModelForm,
  RuntimeAddForm,
  RuntimeEditForm,
} from "../../../apps/web/src/lib/features/settings/schemas/worker-pool.schema.ts";
import { createPoolsStamps } from "../../../apps/web/src/lib/features/settings/server/pools-stamps.ts";
import {
  addRuntime,
  checkRuntime,
  editRuntime,
  saveModel,
  switchRuntime,
  workerPoolView,
  type ModelView,
  type WorkerPoolDeps,
} from "../../../apps/web/src/lib/features/settings/server/worker-pool.service.ts";

const KNOWN: readonly KnownRuntime[] = [
  { profile: "pi", label: "one", command: "agent-one", args: ["--acp"], skillDelivery: "flag" },
  { profile: "pig", label: "two", command: "agent-two", args: [], skillDelivery: "inline" },
];

const PI = idOf("agent", "pi");
const ref = (modelId: string): ModelRef => ({ agentId: PI, modelId });
const offers = (...ids: string[]) =>
  ok({ models: ids.map((id) => ({ id, thinkingLevels: ["high", "low", "turbo"] })) });
const scoring = (tier: ModelScoring["tier"], value: number): ModelScoring => ({
  tier,
  scores: uniformScores(value),
  reason: "r",
});

function setup() {
  const repo = new InMemoryPoolsRepository();
  const script: ConstructorParameters<typeof ScriptedAgentProbe>[0] = {};
  const scripted = new ScriptedAgentProbe(script);
  const probing = { throws: false, calls: 0 };
  const probe: AgentProbe = {
    check: async (agent, options) => {
      probing.calls++;
      if (probing.throws) throw new Error("probe exploded");
      return scripted.check(agent, options);
    },
  };
  const bus = new InMemoryEventBus();
  const stamps = createPoolsStamps(bus, "e");
  const errors: { msg: string; fields?: unknown }[] = [];
  const logger: Logger = {
    ...noopLogger,
    error: (msg, fields) => {
      errors.push({ msg, fields });
    },
  };
  const pools = createModelPools({
    repo,
    probe,
    registry: new StaticModelRegistry([]),
    limits: async () => ({ totalSessions: 8, shapingSessions: 2 }),
    clock: new ManualClock(new Date("2026-12-01T10:00:00Z")),
    logger: noopLogger,
    tracer: noopTracer,
    bus,
    ids: new SequentialIdGenerator(),
    credentials: inMemoryCredentialStore(),
    catalog: scriptedProviderCatalog({ ok: true, value: [] }),
    usage: staticModelUsage({}),
    builtin: staticBuiltinCatalog([]),
  });
  const deps: WorkerPoolDeps = { pools, stamps, known: KNOWN, logger };
  return { repo, script, probing, bus, stamps, errors, pools, deps };
}
type Ctx = ReturnType<typeof setup>;

const known = (runtime: string): RuntimeAddForm => ({ runtime, args: [] });
const custom = (id: string): RuntimeAddForm => ({
  runtime: "custom",
  id,
  command: "goose",
  args: ["acp"],
  skillDelivery: "flag",
  sessionLimit: 2,
});
const edit = (patch: Partial<RuntimeEditForm> = {}): RuntimeEditForm => ({
  agentId: "pi",
  command: "agent-one",
  args: ["--acp"],
  skillDelivery: "flag",
  sessionLimit: 1,
  ...patch,
});

/** The runtime `pi`, checked, offering `model-a`. */
async function added(c: Ctx): Promise<void> {
  c.script.pi = offers("model-a");
  expect((await addRuntime(c.deps, known("pi"))).ok).toBe(true);
}

async function viewed(c: Ctx, modelId = "model-a"): Promise<ModelView> {
  const view = await workerPoolView(c.deps);
  const model = view.runtimes.flatMap((r) => r.models).find((m) => m.modelId === modelId);
  if (model === undefined) throw new Error(`no model ${modelId}`);
  return model;
}

/** The form as opened on `shown`, submitted with the same values except `changes`. */
function formOf(shown: ModelView, changes: Partial<ModelForm> = {}): ModelForm {
  const { enabled, tier, sessionLimit, breaksCache, scores } = shown;
  return {
    agentId: shown.agentId,
    modelId: shown.modelId,
    shown: { enabled, tier, sessionLimit, breaksCache, scores },
    enabled,
    tier: tier ?? "",
    ...(sessionLimit === null ? {} : { sessionLimit }),
    breaksCache: breaksCache === null ? "" : `${breaksCache}`,
    scores: SCORED_TAGS.map((tag) => {
      const value = scores[tag];
      return value === undefined ? { tag } : { tag, value };
    }),
    ...changes,
  };
}

const candidateIds = async (pools: ModelPools) =>
  (await pools.candidates({ role: "main", frontierAllowed: true })).map((c) => c.model.modelId);

async function usable(c: Ctx): Promise<void> {
  await added(c);
  expect((await c.pools.editModel(ref("model-a"), { enabled: true, tier: "deep" })).ok).toBe(true);
}

describe("workerPoolView", () => {
  test.each([2, 20])("reads each list once for %i models", async (count) => {
    const c = setup();
    await c.repo.insertAgent(agentOf(PI));
    await c.repo.saveModels(Array.from({ length: count }, (_, i) => modelOf(PI, `m-${i}`)));
    const calls = { listAgents: 0, listModels: 0, eligibleModels: 0 };
    const pools: WorkerPoolDeps["pools"] = {
      ...c.pools,
      listAgents: () => {
        calls.listAgents++;
        return c.pools.listAgents();
      },
      listModels: (id) => {
        calls.listModels++;
        return c.pools.listModels(id);
      },
      eligibleModels: (q) => {
        calls.eligibleModels++;
        return c.pools.eligibleModels(q);
      },
    };
    const view = await workerPoolView({ ...c.deps, pools });
    expect(view.runtimes[0]?.models).toHaveLength(count);
    expect(calls).toEqual({ listAgents: 1, listModels: 1, eligibleModels: 1 });
  });

  test("offers the known runtimes and then Custom, marking the added ones", async () => {
    const c = setup();
    await added(c);
    expect((await workerPoolView(c.deps)).choices).toEqual([
      { key: "pi", label: "one", added: true },
      { key: "pig", label: "two", added: false },
      { key: "custom", label: "Custom", added: false },
    ]);
  });

  test("shows the values, sources and offered efforts of a model", async () => {
    const c = setup();
    await added(c);
    await c.pools.applyScoring(ref("model-a"), scoring("broad", 0.3));
    expect(await viewed(c)).toMatchObject({
      agentId: "pi",
      modelId: "model-a",
      available: true,
      enabled: false,
      tier: "broad",
      tierSource: "decider",
      scoresSource: "decider",
      breaksCache: null,
      breaksCacheSource: null,
      sessionLimit: null,
      efforts: ["low", "high"],
      used: false,
      reason: "disabled",
    });
  });

  test("uses a model exactly when eligibleModels holds it, and words every other one", async () => {
    const c = setup();
    const at = new Date(0);
    const passed = { ok: true, at } as const;
    const agents = {
      off: agentOf(idOf("agent", "off"), { enabled: false, lastCheck: passed }),
      failed: agentOf(idOf("agent", "failed"), {
        lastCheck: { ok: false, at, code: "timeout", message: "slow" },
      }),
      never: agentOf(idOf("agent", "never")),
      fine: agentOf(idOf("agent", "fine"), { lastCheck: passed }),
    };
    for (const agent of Object.values(agents)) await c.repo.insertAgent(agent);
    const ready = { enabled: true, tier: "deep" } as const;
    await c.repo.saveModels([
      modelOf(agents.off.id, "off-model", ready),
      modelOf(agents.failed.id, "failed-model", ready),
      modelOf(agents.never.id, "never-model", ready),
      modelOf(agents.fine.id, "ready", ready),
      modelOf(agents.fine.id, "frontier", { enabled: true, tier: "frontier" }),
      modelOf(agents.fine.id, "disabled", { tier: "deep" }),
      modelOf(agents.fine.id, "gone", { ...ready, available: false }),
      modelOf(agents.fine.id, "untiered", { enabled: true }),
    ]);
    const models = (await workerPoolView(c.deps)).runtimes.flatMap((r) => r.models);
    const eligible = await c.pools.eligibleModels({ role: "main", frontierAllowed: true });
    const inPool = eligible.map((m) => m.model.modelId).toSorted();
    expect(
      models
        .filter((m) => m.used)
        .map((m) => m.modelId)
        .toSorted(),
    ).toEqual(inPool);
    expect(Object.fromEntries(models.map((m) => [m.modelId, m.reason]))).toEqual({
      "off-model": "runtime-off",
      "failed-model": "check-failed",
      "never-model": "not-checked",
      ready: null,
      frontier: null,
      disabled: "disabled",
      gone: "not-offered",
      untiered: "no-tier",
    });
  });

  test("carries the worker stamp read before the lists", async () => {
    const c = setup();
    const pools: WorkerPoolDeps["pools"] = {
      ...c.pools,
      listAgents: async () => {
        await c.bus.publish([
          {
            id: idOf("event", "e1"),
            type: "pools.changed",
            occurredAt: new Date(0),
            payload: { scope: "worker" },
          },
        ]);
        return c.pools.listAgents();
      },
    };
    const view = await workerPoolView({ ...c.deps, pools });
    expect([view.version, c.stamps.stamp("worker")]).toEqual(["e.0", "e.1"]);
  });
});

describe("runtimes", () => {
  test("a known runtime is stored with limit 1 and checked", async () => {
    const c = setup();
    await added(c);
    const [runtime] = (await workerPoolView(c.deps)).runtimes;
    expect(runtime).toMatchObject({
      id: "pi",
      command: "agent-one",
      args: ["--acp"],
      skillDelivery: "flag",
      sessionLimit: 1,
      enabled: true,
      lastCheck: { ok: true },
    });
    expect(runtime?.models.map((m) => m.modelId)).toEqual(["model-a"]);
  });

  test("a custom runtime keeps its own fields", async () => {
    const c = setup();
    c.script.goose = offers("g");
    expect((await addRuntime(c.deps, custom("goose"))).ok).toBe(true);
    expect(await c.pools.listAgents()).toMatchObject([
      { id: "goose", command: "goose", args: ["acp"], sessionLimit: 2 },
    ]);
  });

  test("a failing check keeps the runtime with its code and message", async () => {
    const c = setup();
    c.script.pi = err(domainError("start-failed", "cannot start agent-one"));
    expect((await addRuntime(c.deps, known("pi"))).ok).toBe(true);
    const [runtime] = (await workerPoolView(c.deps)).runtimes;
    expect(runtime?.lastCheck).toMatchObject({
      ok: false,
      code: "start-failed",
      message: "cannot start agent-one",
    });
  });

  test("a check that throws keeps the runtime unchecked and is logged once", async () => {
    const c = setup();
    c.probing.throws = true;
    expect((await addRuntime(c.deps, known("pi"))).ok).toBe(true);
    expect((await workerPoolView(c.deps)).runtimes).toMatchObject([{ id: "pi", lastCheck: null }]);
    expect(c.errors).toHaveLength(1);
    expect(c.errors[0]?.fields).toEqual({ "agent.id": "pi", error: "Error" });
  });

  test.each([
    ["runtime", known("pi")],
    ["id", custom("pi")],
  ])("an added id is refused on the %s field", async (field, input) => {
    const c = setup();
    await added(c);
    const again = await addRuntime(c.deps, input);
    expect(!again.ok && again.error).toEqual([{ path: [field], message: "pi is already added." }]);
    expect(await c.pools.listAgents()).toHaveLength(1);
  });

  test("the reserved id is refused on the id field", async () => {
    const c = setup();
    const refused = await addRuntime(c.deps, custom("pi-ai"));
    expect(!refused.ok && refused.error.map((i) => i.path)).toEqual([["id"]]);
    expect(await c.pools.listAgents()).toEqual([]);
  });

  test("a runtime that is not known is refused and nothing is stored", async () => {
    const c = setup();
    const refused = await addRuntime(c.deps, known("ghost"));
    expect(!refused.ok && refused.error).toEqual([
      { path: [], message: "This runtime no longer exists.", gone: true },
    ]);
    expect(await c.pools.listAgents()).toEqual([]);
  });

  test("a limit change runs no check", async () => {
    const c = setup();
    await added(c);
    expect((await editRuntime(c.deps, edit({ sessionLimit: 6 }))).ok).toBe(true);
    expect(c.probing.calls).toBe(1);
    expect(await c.pools.listAgents()).toMatchObject([
      { sessionLimit: 6, lastCheck: { ok: true } },
    ]);
  });

  const changedLines: Partial<RuntimeEditForm>[] = [{ command: "other" }, { args: ["--other"] }];

  test.each(changedLines)("a changed command line is checked again: %o", async (patch) => {
    const c = setup();
    await added(c);
    c.script.pi = offers("model-b");
    expect((await editRuntime(c.deps, edit(patch))).ok).toBe(true);
    expect(c.probing.calls).toBe(2);
    expect((await viewed(c, "model-b")).available).toBe(true);
  });

  test("the old check does not stand for a new command whose check throws", async () => {
    const c = setup();
    await usable(c);
    expect(await candidateIds(c.pools)).toEqual(["model-a"]);
    c.probing.throws = true;
    expect((await editRuntime(c.deps, edit({ command: "other" }))).ok).toBe(true);
    expect((await workerPoolView(c.deps)).runtimes[0]?.lastCheck).toBeNull();
    expect(await candidateIds(c.pools)).toEqual([]);
    expect(c.errors).toHaveLength(1);
  });

  test("limit 0 is refused on the limit field and nothing is stored", async () => {
    const c = setup();
    await added(c);
    const refused = await editRuntime(c.deps, edit({ sessionLimit: 0 }));
    expect(!refused.ok && refused.error).toEqual([
      { path: ["sessionLimit"], message: "Use a whole number of at least 1." },
    ]);
    expect(await c.pools.listAgents()).toMatchObject([{ sessionLimit: 1 }]);
  });

  test("the models of an off runtime are no candidates until it is on again", async () => {
    const c = setup();
    await usable(c);
    expect((await switchRuntime(c.deps, { agentId: "pi", enabled: false })).ok).toBe(true);
    expect(await candidateIds(c.pools)).toEqual([]);
    expect(await viewed(c)).toMatchObject({ enabled: true, reason: "runtime-off" });
    expect((await switchRuntime(c.deps, { agentId: "pi", enabled: true })).ok).toBe(true);
    expect(await candidateIds(c.pools)).toEqual(["model-a"]);
  });

  test("Check runs the start check again", async () => {
    const c = setup();
    c.script.pi = err(domainError("timeout", "slow"));
    await addRuntime(c.deps, known("pi"));
    c.script.pi = offers("model-a");
    expect((await checkRuntime(c.deps, { agentId: "pi" })).ok).toBe(true);
    expect((await workerPoolView(c.deps)).runtimes[0]?.lastCheck).toMatchObject({ ok: true });
  });

  test.each(["ghost", "not an id"])("an unknown runtime %p is a form-level issue", async (id) => {
    const c = setup();
    const gone = [{ path: [], message: "This runtime no longer exists.", gone: true as const }];
    for (const result of [
      await editRuntime(c.deps, edit({ agentId: id })),
      await switchRuntime(c.deps, { agentId: id, enabled: true }),
      await checkRuntime(c.deps, { agentId: id }),
    ]) {
      expect(!result.ok && result.error).toEqual(gone);
    }
  });
});

describe("saveModel", () => {
  test("a changed limit keeps the decider as the source of the tier", async () => {
    const c = setup();
    await added(c);
    await c.pools.applyScoring(ref("model-a"), scoring("broad", 0.3));
    const shown = await viewed(c);
    expect((await saveModel(c.deps, formOf(shown, { sessionLimit: 3 }))).ok).toBe(true);
    expect(await viewed(c)).toMatchObject({
      sessionLimit: 3,
      tier: "broad",
      tierSource: "decider",
      scoresSource: "decider",
    });
  });

  test("a scoring after the form was opened is not turned into a user value", async () => {
    const c = setup();
    await added(c);
    await c.pools.applyScoring(ref("model-a"), scoring("broad", 0.3));
    const shown = await viewed(c);
    await c.pools.applyScoring(ref("model-a"), scoring("deep", 0.6));
    expect((await saveModel(c.deps, formOf(shown, { sessionLimit: 3 }))).ok).toBe(true);
    expect(await viewed(c)).toMatchObject({
      sessionLimit: 3,
      tier: "deep",
      tierSource: "decider",
      scoresSource: "decider",
    });
  });

  test("a user score stays through a later scoring", async () => {
    const c = setup();
    await added(c);
    await c.pools.applyScoring(ref("model-a"), scoring("broad", 0.4));
    const shown = await viewed(c);
    const scores = formOf(shown).scores.map((s) =>
      s.tag === "backend" ? { tag: s.tag, value: 0.9 } : s,
    );
    expect((await saveModel(c.deps, formOf(shown, { scores }))).ok).toBe(true);
    await c.pools.applyScoring(ref("model-a"), scoring("broad", 0.3));
    const after = await viewed(c);
    expect([after.scores.backend, after.scoresSource]).toEqual([0.9, "user"]);
  });

  test("stores tier, cache trait and enabled as chosen", async () => {
    const c = setup();
    await added(c);
    const shown = await viewed(c);
    const form = formOf(shown, { enabled: true, tier: "deep", breaksCache: "false" });
    expect((await saveModel(c.deps, form)).ok).toBe(true);
    expect(await viewed(c)).toMatchObject({
      enabled: true,
      tier: "deep",
      tierSource: "user",
      breaksCache: false,
      breaksCacheSource: "user",
      used: true,
      reason: null,
    });
  });

  test("an emptied score is refused on its field and nothing is stored", async () => {
    const c = setup();
    await added(c);
    await c.pools.applyScoring(ref("model-a"), scoring("broad", 0.4));
    const shown = await viewed(c);
    const scores = formOf(shown).scores.map((s) => (s.tag === "backend" ? { tag: s.tag } : s));
    const refused = await saveModel(c.deps, formOf(shown, { scores, sessionLimit: 3 }));
    expect(!refused.ok && refused.error).toEqual([
      {
        path: ["scores", String(SCORED_TAGS.indexOf("backend")), "value"],
        message: "Use a number from 0 to 1.",
      },
    ]);
    expect(await viewed(c)).toMatchObject({ sessionLimit: null, scores: { backend: 0.4 } });
  });

  test.each(["ghost", "model-a"])("an unknown model %s is a form-level issue", async (modelId) => {
    const c = setup();
    await added(c);
    const shown = await viewed(c);
    const agentId = modelId === "ghost" ? "pi" : "not an id";
    const refused = await saveModel(c.deps, formOf(shown, { agentId, modelId }));
    expect(!refused.ok && refused.error).toEqual([
      { path: [], message: "This model no longer exists.", gone: true },
    ]);
  });
});
