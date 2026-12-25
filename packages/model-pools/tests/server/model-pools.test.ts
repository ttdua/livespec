import { beforeEach, describe, expect, test } from "bun:test";
import {
  domainError,
  err,
  idOf,
  ok,
  type Logger,
  type ModelRef,
  type ModelScoring,
  type SessionRole,
  type Span,
  type SpanAttributes,
  type Tracer,
} from "@livespec/contracts";
import {
  InMemoryEventBus,
  ManualClock,
  noopLogger,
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
} from "../fakes/index.ts";
import { uniformScores } from "../fakes/scores.ts";
import { agentOf, modelOf } from "../testing/repository-contract.ts";
import { createModelPools, type ModelPools } from "../../src/server/model-pools.ts";
import { type ProbeReport, type WorkerModel } from "../../src/index.ts";

type Recorded = { name: string; attributes: Record<string, string | number | boolean> };

function recordingTracer(): Tracer & { spans: Recorded[] } {
  const spans: Recorded[] = [];
  return {
    spans,
    span<T>(name: string, fn: (span: Span) => T, attributes?: SpanAttributes): T {
      const rec: Recorded = { name, attributes: { ...attributes } };
      spans.push(rec);
      return fn({
        setAttribute: (k, v) => {
          rec.attributes[k] = v;
        },
        recordError: () => {},
      });
    },
  };
}

function recordingLogger(): Logger & { warnings: { msg: string; fields?: unknown }[] } {
  const warnings: { msg: string; fields?: unknown }[] = [];
  return {
    ...noopLogger,
    warnings,
    warn: (msg, fields) => {
      warnings.push({ msg, fields });
    },
  };
}

const PI = idOf("agent", "pi");
const ref = (modelId: string): ModelRef => ({ agentId: PI, modelId });
const report = (...ids: string[]): ProbeReport => ({
  models: ids.map((id) => ({ id, thinkingLevels: ["low", "high"] })),
});
const SCORES = uniformScores(5);

type Ctx = {
  pools: ModelPools;
  repo: InMemoryPoolsRepository;
  script: Record<string, Awaited<ReturnType<ScriptedAgentProbe["check"]>>>;
  probe: ScriptedAgentProbe;
  clock: ManualClock;
  tracer: ReturnType<typeof recordingTracer>;
  logger: ReturnType<typeof recordingLogger>;
  bus: InMemoryEventBus;
  limits: { totalSessions: number; shapingSessions: number };
  usage: Record<string, { id: string; name: string }[]>;
};

function setup(): Ctx {
  const repo = new InMemoryPoolsRepository();
  const script: Ctx["script"] = {};
  const probe = new ScriptedAgentProbe(script);
  const clock = new ManualClock(new Date("2026-12-01T10:00:00Z"));
  const tracer = recordingTracer();
  const logger = recordingLogger();
  const bus = new InMemoryEventBus();
  const limits = { totalSessions: 8, shapingSessions: 2 };
  const registry = new StaticModelRegistry([
    {
      provider: "anthropic",
      id: "claude-opus-5",
      cost: { input: 3, output: 15 },
      supportsMidConvoEffort: true,
    },
  ]);
  const usage: Ctx["usage"] = {};
  const pools = createModelPools({
    repo,
    probe,
    registry,
    limits: async () => limits,
    clock,
    logger,
    tracer,
    bus,
    ids: new SequentialIdGenerator(),
    probeTimeoutMs: 1234,
    credentials: inMemoryCredentialStore(),
    catalog: scriptedProviderCatalog({ ok: true, value: [] }),
    usage: staticModelUsage(usage),
    builtin: staticBuiltinCatalog([{ id: "anthropic", name: "Anthropic" }]),
  });
  return { pools, repo, script, probe, clock, tracer, logger, bus, limits, usage };
}

let c: Ctx;
beforeEach(async () => {
  c = setup();
  // Orchestrator models need a registered provider.
  await c.repo.insertProvider({ kind: "builtin", id: "anthropic", name: "Anthropic" });
});

async function agentChecked(...ids: string[]): Promise<void> {
  await c.pools.addAgent({ id: "pi", command: "pi", skillDelivery: "flag", sessionLimit: 4 });
  c.script.pi = ok(report(...ids));
  await c.pools.checkAgent(PI);
}

async function ready(modelId: string, patch: Parameters<ModelPools["editModel"]>[1] = {}) {
  const r = await c.pools.editModel(ref(modelId), { tier: "deep", enabled: true, ...patch });
  expect(r.ok).toBe(true);
}

const CUSTOM = {
  kind: "custom",
  id: "commandcode",
  name: "Command Code",
  wire: "openai-completions",
  baseUrl: "https://api.commandcode.ai/provider/v1",
  headers: {},
  auth: "api-key",
  keyHeader: "authorization",
  models: [
    {
      id: "deepseek/deepseek-v4-pro",
      name: "DS",
      contextWindow: 1000,
      maxTokens: 100,
      reasoning: true,
    },
  ],
};

describe("orchestrator pool", () => {
  test("Known model is added", async () => {
    const r = await c.pools.addOrchestratorModel("anthropic/claude-opus-5", "default");
    expect(r.ok).toBe(true);
    expect(await c.pools.listOrchestrator()).toEqual([
      {
        ref: { agentId: idOf("agent", "pi-ai"), modelId: "anthropic/claude-opus-5" },
        notes: "default",
      },
    ]);
  });

  test("Unknown model is refused", async () => {
    const r = await c.pools.addOrchestratorModel("anthropic/nothing-1");
    expect(!r.ok && r.error.code).toBe("unknown-model");
    expect(await c.pools.listOrchestrator()).toEqual([]);
  });

  test("Unregistered provider is refused", async () => {
    const r = await c.pools.addOrchestratorModel("acme/nothing-1");
    expect(!r.ok && r.error.code).toBe("unknown-provider");
    expect(await c.pools.listOrchestrator()).toEqual([]);
  });

  test("Custom provider model is added", async () => {
    await c.pools.registerProvider(CUSTOM);
    const r = await c.pools.addOrchestratorModel("commandcode/deepseek/deepseek-v4-pro");
    expect(r.ok).toBe(true);
    expect((await c.pools.listOrchestrator()).map((m) => m.ref)).toEqual([
      { agentId: idOf("agent", "pi-ai"), modelId: "commandcode/deepseek/deepseek-v4-pro" },
    ]);
  });

  test("Undeclared custom model is refused", async () => {
    await c.pools.registerProvider(CUSTOM);
    const r = await c.pools.addOrchestratorModel("commandcode/gpt-9");
    expect(!r.ok && r.error.code).toBe("unknown-model");
  });

  test("Model used by a project is not removed", async () => {
    await c.pools.addOrchestratorModel("anthropic/claude-opus-5");
    c.usage["anthropic/claude-opus-5"] = [{ id: "p1", name: "Project 1" }];
    const before = c.bus.published.length;
    const r = await c.pools.removeOrchestratorModel("anthropic/claude-opus-5");
    expect(!r.ok && r.error.code).toBe("model-in-use");
    expect(!r.ok && r.error.details).toEqual({ projects: [{ id: "p1", name: "Project 1" }] });
    expect((await c.pools.listOrchestrator()).length).toBe(1);
    expect(c.bus.published.length).toBe(before);
  });

  test("Duplicate model is refused", async () => {
    await c.pools.addOrchestratorModel("anthropic/claude-opus-5");
    const r = await c.pools.addOrchestratorModel("anthropic/claude-opus-5");
    expect(!r.ok && r.error.code).toBe("model-exists");
  });

  test("Removing an orchestrator model", async () => {
    await c.pools.addOrchestratorModel("anthropic/claude-opus-5");
    await c.repo.saveAgent(agentOf(PI));
    const worker = modelOf(PI, "anthropic/claude-opus-5");
    await c.repo.saveModels([worker]);
    await c.pools.removeOrchestratorModel("anthropic/claude-opus-5");
    expect(await c.pools.listOrchestrator()).toEqual([]);
    expect(await c.pools.listModels()).toEqual([worker]);
    expect(await c.repo.findModel(worker.ref)).toEqual(worker);
  });
});

describe("worker agents", () => {
  test("Agent is added", async () => {
    const r = await c.pools.addAgent({
      id: "pi",
      command: "pi",
      args: ["--acp"],
      skillDelivery: "flag",
      sessionLimit: 4,
    });
    expect(r.ok && r.value.enabled).toBe(true);
    expect((await c.pools.listAgents()).map((a) => a.id)).toEqual([PI]);
  });

  test("Duplicate agent is refused", async () => {
    const input = { id: "pi", command: "pi", skillDelivery: "flag", sessionLimit: 4 };
    await c.pools.addAgent(input);
    const r = await c.pools.addAgent(input);
    expect(!r.ok && r.error.code).toBe("agent-exists");
  });

  test("Reserved id is refused", async () => {
    const r = await c.pools.addAgent({
      id: "pi-ai",
      command: "x",
      skillDelivery: "flag",
      sessionLimit: 1,
    });
    expect(!r.ok && r.error.code).toBe("invalid-agent");
  });

  test("Invalid fields are refused", async () => {
    const r = await c.pools.addAgent({
      id: "pi",
      command: "",
      skillDelivery: "copy",
      sessionLimit: 0,
    });
    expect(!r.ok && r.error.code).toBe("invalid-agent");
    expect(await c.pools.listAgents()).toEqual([]);
  });

  test("Agent is edited", async () => {
    await agentChecked("anthropic/claude-opus-5");
    await ready("anthropic/claude-opus-5");
    await c.pools.editAgent(PI, { sessionLimit: 1 });
    await c.pools.editAgent(PI, { sessionLimit: 4, args: ["--verbose"] });
    await c.pools.checkAgent(PI);
    expect(await c.pools.candidates({ role: "main", frontierAllowed: false })).toHaveLength(1);
    await c.pools.editAgent(PI, { enabled: false });
    expect(await c.pools.listAgents()).toEqual([
      expect.objectContaining({ id: PI, sessionLimit: 4, args: ["--verbose"], enabled: false }),
    ]);
    expect(await c.pools.candidates({ role: "main", frontierAllowed: false })).toEqual([]);
  });

  test.each([{ command: "other" }, { args: ["--verbose"] }])(
    "New command clears the check: %p",
    async (patch) => {
      await agentChecked("anthropic/claude-opus-5");
      await ready("anthropic/claude-opus-5");
      await c.pools.editAgent(PI, patch);
      expect((await c.pools.listAgents())[0]?.lastCheck).toBeUndefined();
      expect(await c.pools.candidates({ role: "main", frontierAllowed: false })).toEqual([]);
      await c.pools.checkAgent(PI);
      expect(await c.pools.candidates({ role: "main", frontierAllowed: false })).toHaveLength(1);
    },
  );

  test("Other edits keep the check", async () => {
    await agentChecked("anthropic/claude-opus-5");
    const [before] = await c.pools.listAgents();
    await c.pools.editAgent(PI, { sessionLimit: 4, command: "pi", args: [] });
    expect((await c.pools.listAgents())[0]?.lastCheck).toEqual(before?.lastCheck);
    expect(before?.lastCheck?.ok).toBe(true);
  });

  test("unknown agent edit is refused", async () => {
    const r = await c.pools.editAgent(PI, { sessionLimit: 1 });
    expect(!r.ok && r.error.code).toBe("agent-not-found");
  });
});

describe("agent checks", () => {
  test("a failed check stores lastCheck and leaves the models unchanged", async () => {
    await agentChecked("anthropic/claude-opus-5");
    const before = await c.pools.listModels();
    c.clock.advance(5000);
    c.script.pi = err(domainError("timeout", "no answer"));
    const r = await c.pools.checkAgent(PI);
    expect(r.ok && r.value).toEqual({
      ok: false,
      at: new Date("2026-12-01T10:00:05Z"),
      code: "timeout",
      message: "no answer",
    });
    expect((await c.repo.findAgent(PI))?.lastCheck).toEqual(r.ok ? r.value : undefined);
    expect(await c.pools.listModels()).toEqual(before);
    expect(c.logger.warnings[0]?.fields).toMatchObject({ "agent.id": "pi" });
  });

  test("a successful check applies rediscover and passes the timeout", async () => {
    await agentChecked("anthropic/claude-opus-5");
    expect(c.probe.calls[0]?.options).toEqual({ timeoutMs: 1234 });
    const [m] = await c.pools.listModels();
    expect(m).toMatchObject({ enabled: false, available: true, breaksCache: false });
    expect(m?.cost).toEqual({ input: 3, output: 15 });
  });

  test.each([{ command: "other" }, { args: ["--verbose"] }])(
    "Check of a replaced command is dropped: %p",
    async (patch) => {
      await agentChecked("openai/gpt-6");
      const before = await c.pools.listModels();
      c.script.pi = ok(report("other/m"));
      const probing = Promise.withResolvers<void>();
      const answer = Promise.withResolvers<void>();
      const scripted = c.probe.check.bind(c.probe);
      c.probe.check = async (agent, options) => {
        probing.resolve();
        await answer.promise;
        return scripted(agent, options);
      };
      const checking = c.pools.checkAgent(PI);
      await probing.promise;
      await c.pools.editAgent(PI, patch);
      let changes = 0;
      c.bus.subscribe("pools.changed", () => {
        changes += 1;
      });
      answer.resolve();
      expect((await checking).ok).toBe(true);
      expect((await c.pools.listAgents())[0]?.lastCheck).toBeUndefined();
      expect(await c.pools.listModels()).toEqual(before);
      expect(changes).toBe(0);
    },
  );

  test("unknown agent check is refused", async () => {
    const r = await c.pools.checkAgent(PI);
    expect(!r.ok && r.error.code).toBe("agent-not-found");
  });

  test("New model starts disabled", async () => {
    await agentChecked("openai/gpt-6");
    const [m] = await c.pools.listModels();
    expect(m).toMatchObject({ enabled: false, available: true });
    expect(m?.tier).toBeUndefined();
    expect(m?.scores).toBeUndefined();
  });

  test("Missing model is kept as unavailable", async () => {
    await agentChecked("openai/gpt-6");
    await ready("openai/gpt-6");
    c.script.pi = ok(report("other/m"));
    await c.pools.checkAgent(PI);
    const m = (await c.pools.listModels()).find((x) => x.ref.modelId === "openai/gpt-6");
    expect(m).toMatchObject({ available: false, enabled: true, tier: "deep" });
  });

  test("Rediscovery does not re-seed", async () => {
    await agentChecked("anthropic/claude-opus-5");
    await c.pools.editModel(ref("anthropic/claude-opus-5"), { cost: { input: 9, output: 9 } });
    await c.pools.checkAgent(PI);
    const [m] = await c.pools.listModels();
    expect(m?.cost).toEqual({ input: 9, output: 9 });
    expect(m?.breaksCache).toBe(false);
  });

  test("Returning model becomes available", async () => {
    await agentChecked("openai/gpt-6");
    await ready("openai/gpt-6");
    c.script.pi = ok(report("other/m"));
    await c.pools.checkAgent(PI);
    c.script.pi = ok(report("openai/gpt-6"));
    await c.pools.checkAgent(PI);
    const m = (await c.pools.listModels()).find((x) => x.ref.modelId === "openai/gpt-6");
    expect(m).toMatchObject({ available: true, enabled: true, tier: "deep" });
  });
});

describe("model edits", () => {
  beforeEach(() => agentChecked("openai/gpt-6"));

  test("User edits a model", async () => {
    const r = await c.pools.editModel(ref("openai/gpt-6"), { tier: "broad", sessionLimit: 2 });
    expect(r.ok && r.value).toMatchObject({ tier: "broad", tierSource: "user", sessionLimit: 2 });
    expect((await c.repo.findModel(ref("openai/gpt-6")))?.tier).toBe("broad");
  });

  test("Out-of-range score is refused", async () => {
    const r = await c.pools.editModel(ref("openai/gpt-6"), { scores: { speed: 11 } });
    expect(!r.ok && r.error.code).toBe("invalid-model");
    expect((await c.repo.findModel(ref("openai/gpt-6")))?.scores).toBeUndefined();
  });

  test("Unknown model", async () => {
    const r = await c.pools.editModel(ref("nope/x"), { tier: "deep" });
    expect(!r.ok && r.error.code).toBe("model-not-found");
  });
});

describe("trait sources", () => {
  beforeEach(() => agentChecked("openai/gpt-6"));
  const scoring = (over: Partial<ModelScoring> = {}): ModelScoring => ({
    tier: "broad",
    scores: SCORES,
    effortChangeBreaksCache: false,
    reason: "r",
    ...over,
  });

  test("Decider scoring fills an unscored model", async () => {
    const r = await c.pools.applyScoring(ref("openai/gpt-6"), scoring());
    expect(r.ok && r.value).toMatchObject({
      tier: "broad",
      tierSource: "decider",
      scoresSource: "decider",
      breaksCache: false,
      breaksCacheSource: "decider",
    });
  });

  test("User value wins over the decider", async () => {
    await c.pools.editModel(ref("openai/gpt-6"), { tier: "deep" });
    const r = await c.pools.applyScoring(ref("openai/gpt-6"), scoring());
    expect(r.ok && r.value).toMatchObject({ tier: "deep", tierSource: "user" });
  });

  test("Measured loss flags the model", async () => {
    await c.pools.editModel(ref("openai/gpt-6"), { breaksCache: false });
    const r = await c.pools.reportCacheLoss(ref("openai/gpt-6"));
    expect(r.ok && r.value).toMatchObject({ breaksCache: true, breaksCacheSource: "measured" });
  });

  test("unknown model scoring and loss are refused", async () => {
    const a = await c.pools.applyScoring(ref("nope/x"), scoring());
    const b = await c.pools.reportCacheLoss(ref("nope/x"));
    expect(!a.ok && a.error.code).toBe("model-not-found");
    expect(!b.ok && b.error.code).toBe("model-not-found");
  });
});

describe("candidates", () => {
  const q: { role: SessionRole; frontierAllowed: boolean } = {
    role: "main",
    frontierAllowed: false,
  };
  const ids = async (query = q) =>
    (await c.pools.candidates(query)).map((x) => x.model.modelId).toSorted();

  test("Ineligible models are left out", async () => {
    await agentChecked("m/ok", "m/off", "m/untiered", "m/gone", "m/frontier");
    await ready("m/ok");
    await c.pools.editModel(ref("m/off"), { tier: "deep" });
    await c.pools.editModel(ref("m/untiered"), { enabled: true });
    await ready("m/frontier", { tier: "frontier" });
    await ready("m/gone");
    c.script.pi = ok(report("m/ok", "m/off", "m/untiered", "m/frontier"));
    await c.pools.checkAgent(PI);
    expect(await ids()).toEqual(["m/ok"]);
    expect(await ids({ ...q, frontierAllowed: true })).toEqual(["m/frontier", "m/ok"]);
  });

  test("agent never checked or last check failed lists nothing", async () => {
    await c.repo.saveAgent(agentOf(PI));
    await c.repo.saveModels([modelOf(PI, "m/ok", { enabled: true, tier: "deep" })]);
    expect(await ids()).toEqual([]);
    await c.pools.checkAgent(PI);
    expect(await ids()).toEqual([]);
  });

  test("failed last check hides models", async () => {
    await agentChecked("m/ok");
    await ready("m/ok");
    c.script.pi = err(domainError("start-failed", "nope"));
    await c.pools.checkAgent(PI);
    expect(await ids()).toEqual([]);
  });

  const eligibleIds = async (query = q) =>
    (await c.pools.eligibleModels(query)).map((x) => x.model.modelId).toSorted();

  test("Busy model is still eligible", async () => {
    await agentChecked("m/deep-1", "m/deep-2");
    await ready("m/deep-1", { sessionLimit: 1 });
    await ready("m/deep-2");
    await c.pools.slots.acquire({
      sessionId: idOf("session", "s1"),
      model: ref("m/deep-1"),
      role: "implementer",
      purpose: "work",
    });
    const query = { role: "implementer", frontierAllowed: false } as const;
    expect(await ids(query)).toEqual(["m/deep-2"]);
    expect(await eligibleIds(query)).toEqual(["m/deep-1", "m/deep-2"]);
  });

  test("Disabled model is in neither list", async () => {
    await agentChecked("m/on", "m/off");
    await ready("m/on");
    await ready("m/off", { enabled: false });
    expect(await ids()).toEqual(["m/on"]);
    expect(await eligibleIds()).toEqual(["m/on"]);
    c.script.pi = err(domainError("start-failed", "nope"));
    await c.pools.checkAgent(PI);
    expect(await ids()).toEqual([]);
    expect(await eligibleIds()).toEqual([]);
  });

  test("orchestrator role lists no candidates", async () => {
    await agentChecked("m/ok");
    await ready("m/ok");
    expect(await ids({ role: "orchestrator", frontierAllowed: true })).toEqual([]);
    expect(await eligibleIds({ role: "orchestrator", frontierAllowed: true })).toEqual([]);
  });

  test("Full agent hides its models", async () => {
    await agentChecked("m/a", "m/b");
    await ready("m/a");
    await ready("m/b");
    await c.pools.editAgent(PI, { sessionLimit: 1 });
    await c.pools.slots.acquire({
      sessionId: idOf("session", "s1"),
      model: ref("m/a"),
      role: "main",
      purpose: "work",
    });
    expect(await ids()).toEqual([]);
  });

  test("Full shaping limit hides shaping candidates only", async () => {
    c.limits.shapingSessions = 1;
    await agentChecked("m/a");
    await ready("m/a");
    await c.pools.slots.acquire({
      sessionId: idOf("session", "s1"),
      model: ref("m/a"),
      role: "shaping",
      purpose: "work",
    });
    expect(await ids({ role: "shaping", frontierAllowed: false })).toEqual([]);
    expect(await ids({ role: "main", frontierAllowed: false })).toEqual(["m/a"]);
    expect(c.pools.slots.held()).toHaveLength(1);
  });

  test("Blended cost", async () => {
    await agentChecked("anthropic/claude-opus-5");
    await ready("anthropic/claude-opus-5");
    const [cand] = await c.pools.candidates(q);
    expect(cand?.costPerMTokens).toBe(6);
  });

  test("Score source is listed", async () => {
    await agentChecked("m/user", "m/decider", "m/none");
    await ready("m/user", { scores: { data: 0.9 } });
    await ready("m/decider");
    await ready("m/none");
    await c.pools.applyScoring(ref("m/decider"), {
      tier: "deep",
      scores: SCORES,
      reason: "r",
    });
    const sources = Object.fromEntries(
      (await c.pools.candidates(q)).map((x) => [x.model.modelId, x]),
    );
    expect(sources["m/user"]?.scoresSource).toBe("user");
    expect(sources["m/decider"]?.scoresSource).toBe("decider");
    expect(sources["m/none"]).not.toHaveProperty("scoresSource");
  });

  test("offeredEfforts maps the thinking levels", async () => {
    await agentChecked("m/a");
    expect(await c.pools.offeredEfforts(ref("m/a"))).toEqual(["low", "high"]);
    expect(await c.pools.offeredEfforts(ref("nope/x"))).toEqual([]);
  });
});

describe("ledger limits", () => {
  test("an agent limit edited through editAgent is enforced at once", async () => {
    await agentChecked("m/a");
    const req = (n: string) => ({
      sessionId: idOf("session", n),
      model: ref("m/a"),
      role: "main" as const,
      purpose: "work" as const,
    });
    expect((await c.pools.slots.acquire(req("s1"))).ok).toBe(true);
    await c.pools.editAgent(PI, { sessionLimit: 1 });
    const r = await c.pools.slots.acquire(req("s2"));
    expect(!r.ok && r.error.details).toEqual({ limit: "agent" });
  });
});

describe("tracing", () => {
  test("Agent check is traced", async () => {
    await agentChecked("m/a");
    const spans = c.tracer.spans.filter((s) => s.name === "pools.check-agent");
    expect(spans).toEqual([{ name: "pools.check-agent", attributes: { "agent.id": "pi" } }]);
  });

  test("a refused addAgent records error.code", async () => {
    const input = { id: "pi", command: "pi", skillDelivery: "flag", sessionLimit: 4 };
    await c.pools.addAgent(input);
    await c.pools.addAgent(input);
    const spans = c.tracer.spans.filter((s) => s.name === "pools.add-agent");
    expect(spans[1]?.attributes["error.code"]).toBe("agent-exists");
  });
});

describe("command spans", () => {
  const spanOf = (name: string) => c.tracer.spans.find((x) => x.name === name);

  test("edit-agent and edit-model record error.code on refusal", async () => {
    await c.pools.editAgent(PI, { sessionLimit: 1 });
    expect(spanOf("pools.edit-agent")?.attributes).toMatchObject({
      "agent.id": "pi",
      "error.code": "agent-not-found",
    });
    await agentChecked("m/a");
    await c.pools.editModel(ref("m/a"), { scores: { speed: 11 } });
    expect(spanOf("pools.edit-model")?.attributes["error.code"]).toBe("invalid-model");
  });

  test("every command opens a span with its name", async () => {
    await agentChecked("m/a");
    const scoring: ModelScoring = { tier: "broad", scores: SCORES, reason: "r" };
    await c.pools.addOrchestratorModel("anthropic/claude-opus-5");
    await c.pools.removeOrchestratorModel("anthropic/claude-opus-5");
    await c.pools.editAgent(PI, { sessionLimit: 2 });
    await c.pools.applyScoring(ref("m/a"), scoring);
    await c.pools.reportCacheLoss(ref("m/a"));
    const names = new Set(c.tracer.spans.map((x) => x.name));
    for (const n of [
      "add-orchestrator-model",
      "remove-orchestrator-model",
      "edit-agent",
      "apply-scoring",
      "report-cache-loss",
    ]) {
      expect(names.has(`pools.${n}`)).toBe(true);
    }
  });
});

describe("concurrency", () => {
  test("edit during a slow check survives", async () => {
    await agentChecked("m/a");
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const slow: ScriptedAgentProbe["check"] = async () => {
      await gate;
      return ok(report("m/a"));
    };
    c.probe.check = slow;
    const checking = c.pools.checkAgent(PI);
    await c.pools.editModel(ref("m/a"), { tier: "deep", enabled: true });
    release();
    await checking;
    const m: WorkerModel | undefined = await c.repo.findModel(ref("m/a"));
    expect(m).toMatchObject({ tier: "deep", enabled: true });
  });
});

describe("pool change events", () => {
  const eventScoring: ModelScoring = {
    tier: "broad",
    scores: SCORES,
    effortChangeBreaksCache: false,
    reason: "r",
  };
  const changed = (): unknown[] =>
    c.bus.published.map((e) => ({ type: e.type, payload: e.payload }));
  const worker = (modelId?: string) => ({
    type: "pools.changed",
    payload:
      modelId === undefined
        ? { scope: "worker", agentId: PI }
        : { scope: "worker", agentId: PI, modelId },
  });

  test("addAgent publishes pools.changed", async () => {
    await c.pools.addAgent({ id: "pi", command: "pi", skillDelivery: "flag", sessionLimit: 4 });
    expect(changed()).toEqual([worker()]);
  });

  test("editAgent publishes pools.changed", async () => {
    await c.pools.addAgent({ id: "pi", command: "pi", skillDelivery: "flag", sessionLimit: 4 });
    await c.pools.editAgent(PI, { command: "pi2" });
    expect(changed()).toEqual([worker(), worker()]);
  });

  test("editModel publishes pools.changed", async () => {
    await agentChecked("openai/gpt-6");
    const before = changed().length;
    await ready("openai/gpt-6");
    expect(changed().slice(before)).toEqual([worker("openai/gpt-6")]);
  });

  test("editModel with unchanged values publishes", async () => {
    await agentChecked("openai/gpt-6");
    await ready("openai/gpt-6");
    const before = changed().length;
    await ready("openai/gpt-6");
    expect(changed().slice(before)).toEqual([worker("openai/gpt-6")]);
  });

  test("applyScoring publishes pools.changed", async () => {
    await agentChecked("openai/gpt-6");
    const before = changed().length;
    await c.pools.applyScoring(ref("openai/gpt-6"), eventScoring);
    expect(changed().slice(before)).toEqual([worker("openai/gpt-6")]);
  });

  test("reportCacheLoss publishes pools.changed", async () => {
    await agentChecked("openai/gpt-6");
    const before = changed().length;
    await c.pools.reportCacheLoss(ref("openai/gpt-6"));
    expect(changed().slice(before)).toEqual([worker("openai/gpt-6")]);
  });

  test("orchestrator add and remove publish", async () => {
    const id = "anthropic/claude-opus-5";
    await c.pools.addOrchestratorModel(id);
    await c.pools.removeOrchestratorModel(id);
    const event = { type: "pools.changed", payload: { scope: "orchestrator", modelId: id } };
    expect(changed()).toEqual([event, event]);
  });

  test("refused orchestrator add publishes nothing", async () => {
    await c.pools.addOrchestratorModel("anthropic/claude-opus-5");
    const before = changed().length;
    const dup = await c.pools.addOrchestratorModel("anthropic/claude-opus-5");
    const unknown = await c.pools.addOrchestratorModel("anthropic/nope");
    const unregistered = await c.pools.addOrchestratorModel("nope/x");
    expect(!dup.ok && dup.error.code).toBe("model-exists");
    expect(!unknown.ok && unknown.error.code).toBe("unknown-model");
    expect(!unregistered.ok && unregistered.error.code).toBe("unknown-provider");
    expect(changed().length).toBe(before);
  });

  test("removing an absent orchestrator model publishes nothing", async () => {
    await c.pools.removeOrchestratorModel("anthropic/claude-opus-5");
    expect(changed()).toEqual([]);
  });

  test("refused mutations publish nothing", async () => {
    await c.pools.addAgent({ id: "pi", command: "pi", skillDelivery: "flag", sessionLimit: 4 });
    const before = changed().length;
    const dup = await c.pools.addAgent({
      id: "pi",
      command: "pi",
      skillDelivery: "flag",
      sessionLimit: 4,
    });
    const invalid = await c.pools.addAgent({
      id: "",
      command: "",
      skillDelivery: "flag",
      sessionLimit: 4,
    });
    const model = await c.pools.editModel(ref("nope/x"), { enabled: true });
    expect([dup.ok, invalid.ok, model.ok]).toEqual([false, false, false]);
    expect(changed().length).toBe(before);
  });

  test("checkAgent publishes on success and on failed probe", async () => {
    await c.pools.addAgent({ id: "pi", command: "pi", skillDelivery: "flag", sessionLimit: 4 });
    const before = changed().length;
    c.script.pi = ok(report("openai/gpt-6"));
    await c.pools.checkAgent(PI);
    c.script.pi = err(domainError("timeout", "no answer"));
    await c.pools.checkAgent(PI);
    expect(changed().slice(before)).toEqual([worker(), worker()]);
  });

  test("unknown agent check publishes nothing", async () => {
    await c.pools.checkAgent(PI);
    expect(changed()).toEqual([]);
  });

  test("a rejecting bus does not fail applyScoring", async () => {
    await agentChecked("openai/gpt-6");
    c.bus.publish = () => Promise.reject(new Error("bus down"));
    c.logger.warnings.length = 0;
    const r = await c.pools.applyScoring(ref("openai/gpt-6"), eventScoring);
    expect(r.ok).toBe(true);
    expect((await c.repo.findModel(ref("openai/gpt-6")))?.tierSource).toBe("decider");
    expect(c.logger.warnings).toHaveLength(1);
  });
});
