import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AuthContext, CredentialStore } from "@earendil-works/pi-ai";
import {
  idOf,
  type DomainError,
  type Logger,
  type ModelRef,
  type Result,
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
  ScriptedAgentProbe,
  StaticModelRegistry,
  inMemoryCredentialStore,
  scriptedProviderCatalog,
  staticBuiltinCatalog,
  staticModelUsage,
} from "../fakes/index.ts";
import type { OrchestratorProvider } from "../../src/domain/orchestrator-providers.ts";
import type { RegistryEntry } from "../../src/domain/values.ts";
import { createModelPools, type ModelPools } from "../../src/server/model-pools.ts";
import { fileCredentialStore } from "../../src/adapters/credential-file.ts";
import { createOrchestratorModelSource } from "../../src/adapters/pi-model-source.ts";

/** Equal to the orchestrator's `isolatedAuthContext` (model-pools must not import it). */
const isolated: AuthContext = { env: async () => undefined, fileExists: async () => false };

const SECRET = "sk-SECRET-1";

type Received = { method: string; path: string; headers: Record<string, string> };

const OPENAI_SSE = [
  `data: ${JSON.stringify({
    id: "c1",
    object: "chat.completion.chunk",
    created: 1,
    model: "m",
    choices: [{ index: 0, delta: { role: "assistant", content: "hi" }, finish_reason: null }],
  })}`,
  `data: ${JSON.stringify({
    id: "c1",
    object: "chat.completion.chunk",
    created: 1,
    model: "m",
    choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
  })}`,
  "data: [DONE]",
  "",
].join("\n\n");

const anthropicEvent = (type: string, data: object): string =>
  `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
const ANTHROPIC_SSE = [
  anthropicEvent("message_start", {
    message: {
      id: "msg_1",
      type: "message",
      role: "assistant",
      model: "m",
      content: [],
      stop_reason: null,
      stop_sequence: null,
      usage: { input_tokens: 1, output_tokens: 0 },
    },
  }),
  anthropicEvent("content_block_start", { index: 0, content_block: { type: "text", text: "" } }),
  anthropicEvent("content_block_delta", { index: 0, delta: { type: "text_delta", text: "hi" } }),
  anthropicEvent("content_block_stop", { index: 0 }),
  anthropicEvent("message_delta", {
    delta: { stop_reason: "end_turn", stop_sequence: null },
    usage: { output_tokens: 1 },
  }),
  anthropicEvent("message_stop", {}),
].join("");

let server: ReturnType<typeof Bun.serve>;
let received: Received[] = [];
let origin = "";

beforeAll(() => {
  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(req) {
      const url = new URL(req.url);
      received.push({
        method: req.method,
        path: url.pathname,
        headers: Object.fromEntries(req.headers.entries()),
      });
      const body = url.pathname.endsWith("/messages") ? ANTHROPIC_SSE : OPENAI_SSE;
      return new Response(body, { headers: { "content-type": "text/event-stream" } });
    },
  });
  origin = `http://127.0.0.1:${server.port}`;
});
afterAll(() => server.stop(true));

const custom = (overrides: Record<string, unknown> = {}) => ({
  kind: "custom",
  id: "commandcode",
  name: "Command Code",
  wire: "openai-completions",
  baseUrl: `${origin}/provider/v1`,
  headers: { "x-team": "core" },
  auth: "api-key",
  keyHeader: "authorization",
  models: [{ id: "gpt-6-sol", name: "Sol", contextWindow: 1000, maxTokens: 100, reasoning: false }],
  ...overrides,
});

const POOL_REGISTRY: RegistryEntry[] = [
  { provider: "anthropic", id: "claude-opus-5" },
  { provider: "openai", id: "gpt-6-sol" },
];

type Ctx = {
  pools: ModelPools;
  credentials: CredentialStore;
  spans: string[];
  lines: string[];
  source(opts?: {
    registry?: StaticModelRegistry;
  }): ReturnType<typeof createOrchestratorModelSource>;
};

function setup(credentials: CredentialStore = inMemoryCredentialStore()): Ctx {
  const spans: string[] = [];
  const lines: string[] = [];
  const tracer: Tracer = {
    span<T>(name: string, fn: (span: Span) => T, attributes?: SpanAttributes): T {
      spans.push(JSON.stringify([name, attributes]));
      return fn({
        setAttribute: (k, v) => {
          spans.push(JSON.stringify([name, k, v]));
        },
        recordError: () => {},
      });
    },
  };
  const record = (level: string) => (msg: string, fields?: unknown) => {
    lines.push(JSON.stringify([level, msg, fields]));
  };
  const logger: Logger = {
    ...noopLogger,
    debug: record("debug"),
    info: record("info"),
    warn: record("warn"),
    error: record("error"),
  };
  const registry = new StaticModelRegistry(POOL_REGISTRY);
  const pools = createModelPools({
    repo: new InMemoryPoolsRepository(),
    probe: new ScriptedAgentProbe({}),
    registry,
    limits: async () => ({ totalSessions: 8, shapingSessions: 2 }),
    clock: new ManualClock(new Date("2026-12-01T10:00:00Z")),
    logger,
    tracer,
    bus: new InMemoryEventBus(),
    ids: new SequentialIdGenerator(),
    credentials,
    catalog: scriptedProviderCatalog({ ok: true, value: [] }),
    usage: staticModelUsage(),
    builtin: staticBuiltinCatalog([
      { id: "anthropic", name: "Anthropic" },
      { id: "openai", name: "OpenAI" },
    ]),
  });
  return {
    pools,
    credentials,
    spans,
    lines,
    source: (opts = {}) =>
      createOrchestratorModelSource({
        pools,
        registry: opts.registry ?? registry,
        credentials,
        authContext: isolated,
      }),
  };
}

const pi = (modelId: string): ModelRef => ({ agentId: idOf("agent", "pi-ai"), modelId });

async function seed(c: Ctx, provider: unknown, modelId: string, key?: string): Promise<void> {
  const registered = await c.pools.registerProvider(provider);
  if (!registered.ok) throw new Error(`register failed: ${registered.error.code}`);
  if (key !== undefined) {
    const set = await c.pools.setProviderKey(registered.value.id, key);
    if (!set.ok) throw new Error(`set key failed: ${set.error.code}`);
  }
  const added = await c.pools.addOrchestratorModel(modelId);
  if (!added.ok) throw new Error(`add model failed: ${added.error.code}`);
}

const reasonOf = (r: Result<unknown, DomainError<string>>): unknown =>
  r.ok ? undefined : (r.error.details as { reason?: unknown } | undefined)?.reason;

async function complete(
  source: ReturnType<typeof createOrchestratorModelSource>,
  provider: string,
  modelId: string,
): Promise<void> {
  const models = source.models();
  const model = models.getModel(provider, modelId);
  if (model === undefined) throw new Error(`model ${provider}/${modelId} not in Models`);
  await models.completeSimple(model, {
    messages: [{ role: "user", content: "hello", timestamp: 0 }],
  });
}

let c: Ctx;
beforeEach(() => {
  received = [];
  c = setup();
});

describe("Orchestrator model source", () => {
  test("Custom provider with a stored key is ready", async () => {
    await seed(c, custom(), "commandcode/gpt-6-sol", SECRET);
    expect(await c.source().check(pi("commandcode/gpt-6-sol"))).toEqual({
      ok: true,
      value: { provider: "commandcode", modelId: "gpt-6-sol" },
    });
  });

  test("Request goes to the custom base URL", async () => {
    await seed(c, custom(), "commandcode/gpt-6-sol", SECRET);
    const source = c.source();
    expect((await source.check(pi("commandcode/gpt-6-sol"))).ok).toBe(true);
    await complete(source, "commandcode", "gpt-6-sol");
    expect(received.map((r) => [r.method, r.path])).toEqual([
      ["POST", "/provider/v1/chat/completions"],
    ]);
    expect(received[0]?.headers["authorization"]).toBe(`Bearer ${SECRET}`);
    expect(received[0]?.headers["x-team"]).toBe("core");
  });

  test("Base URL with a trailing slash posts to one path segment", async () => {
    await seed(c, custom({ baseUrl: `${origin}/provider/v1/` }), "commandcode/gpt-6-sol", SECRET);
    const source = c.source();
    expect((await source.check(pi("commandcode/gpt-6-sol"))).ok).toBe(true);
    await complete(source, "commandcode", "gpt-6-sol");
    expect(received.map((r) => r.path)).toEqual(["/provider/v1/chat/completions"]);
  });

  test("Anthropic wire with an x-api-key key header", async () => {
    const gw = custom({
      id: "gw",
      wire: "anthropic-messages",
      keyHeader: "x-api-key",
      headers: {},
      models: [{ id: "m-1", name: "M", contextWindow: 1000, maxTokens: 100, reasoning: false }],
    });
    await seed(c, gw, "gw/m-1", "k1");
    const source = c.source();
    expect((await source.check(pi("gw/m-1"))).ok).toBe(true);
    await complete(source, "gw", "m-1");
    expect(received.map((r) => [r.method, r.path])).toEqual([["POST", "/provider/v1/messages"]]);
    expect(received[0]?.headers["x-api-key"]).toBe("k1");
    expect(received[0]?.headers["authorization"]).toBeUndefined();
  });

  test("Anthropic wire with an authorization key header sends a bearer token", async () => {
    const gw = custom({
      id: "gw",
      wire: "anthropic-messages",
      headers: {},
      models: [{ id: "m-1", name: "M", contextWindow: 1000, maxTokens: 100, reasoning: false }],
    });
    await seed(c, gw, "gw/m-1", "k1");
    const source = c.source();
    expect((await source.check(pi("gw/m-1"))).ok).toBe(true);
    await complete(source, "gw", "m-1");
    expect(received.map((r) => r.path)).toEqual(["/provider/v1/messages"]);
    expect(received[0]?.headers["authorization"]).toBe("Bearer k1");
    expect(received[0]?.headers["x-api-key"]).toBeUndefined();
  });

  test("Keyless provider sends no stored key", async () => {
    const local = custom({ id: "local", name: "Local" });
    await seed(c, local, "local/gpt-6-sol", "k1");
    const source = c.source();
    expect((await source.check(pi("local/gpt-6-sol"))).ok).toBe(true);
    const edited = await c.pools.editProvider({ ...local, auth: "none" });
    expect(edited.ok).toBe(true);
    expect((await source.check(pi("local/gpt-6-sol"))).ok).toBe(true);
    await complete(source, "local", "gpt-6-sol");
    expect(received).toHaveLength(1);
    expect(JSON.stringify(received[0]?.headers)).not.toContain("k1");
  });

  describe("with OPENAI_API_KEY in the environment", () => {
    let saved: string | undefined;
    beforeEach(() => {
      saved = process.env["OPENAI_API_KEY"];
      process.env["OPENAI_API_KEY"] = "sk-ENV-1";
    });
    afterEach(() => {
      if (saved === undefined) delete process.env["OPENAI_API_KEY"];
      else process.env["OPENAI_API_KEY"] = saved;
    });

    test("Environment key is ignored", async () => {
      await seed(c, { kind: "builtin", id: "openai", name: "OpenAI" }, "openai/gpt-6-sol");
      expect(reasonOf(await c.source().check(pi("openai/gpt-6-sol")))).toBe("no-credential");
    });
  });

  test("Built-in provider with a stored key is ready", async () => {
    await seed(c, { kind: "builtin", id: "openai", name: "OpenAI" }, "openai/gpt-6-sol", SECRET);
    expect(await c.source().check(pi("openai/gpt-6-sol"))).toEqual({
      ok: true,
      value: { provider: "openai", modelId: "gpt-6-sol" },
    });
  });

  test("Model outside the pool", async () => {
    await seed(c, custom(), "commandcode/gpt-6-sol", SECRET);
    const r = await c.source().check(pi("commandcode/other"));
    expect(r).toEqual({
      ok: false,
      error: {
        code: "model-unavailable",
        message: "orchestrator model unavailable: not-in-pool",
        details: { reason: "not-in-pool" },
      },
    });
  });

  test("Model of another agent is not in the pool", async () => {
    await seed(c, custom(), "commandcode/gpt-6-sol", SECRET);
    const r = await c
      .source()
      .check({ agentId: idOf("agent", "claude"), modelId: "commandcode/gpt-6-sol" });
    expect(reasonOf(r)).toBe("not-in-pool");
  });

  test("Built-in model gone from the catalog", async () => {
    await seed(
      c,
      { kind: "builtin", id: "anthropic", name: "Anthropic" },
      "anthropic/claude-opus-5",
    );
    const source = c.source({ registry: new StaticModelRegistry([]) });
    const r = await source.check(pi("anthropic/claude-opus-5"));
    expect(r.ok ? undefined : r.error.message).toBe(
      "orchestrator model unavailable: unknown-provider",
    );
    expect(reasonOf(r)).toBe("unknown-provider");
  });

  // The pool can hold a model its provider no longer serves (older data, a store edited past the
  // service guards), so these two drive the source over a hand-made pools view.
  const sourceOver = (provider: OrchestratorProvider | undefined) =>
    createOrchestratorModelSource({
      pools: {
        listOrchestrator: async () => [{ ref: pi("commandcode/gpt-6-sol"), notes: "" }],
        findProvider: async () => provider,
      },
      registry: new StaticModelRegistry(POOL_REGISTRY),
      credentials: inMemoryCredentialStore({ commandcode: SECRET }),
      authContext: isolated,
    });

  test("Custom model no longer declared answers unknown-provider", async () => {
    const undeclared: OrchestratorProvider = {
      kind: "custom",
      id: "commandcode",
      name: "Command Code",
      wire: "openai-completions",
      baseUrl: `${origin}/provider/v1`,
      headers: {},
      auth: "api-key",
      keyHeader: "authorization",
      models: [],
    };
    const r = await sourceOver(undeclared).check(pi("commandcode/gpt-6-sol"));
    expect(reasonOf(r)).toBe("unknown-provider");
  });

  test("Built-in provider that pi-ai does not list answers unknown-provider", async () => {
    const source = createOrchestratorModelSource({
      pools: {
        listOrchestrator: async () => [{ ref: pi("nopi/m-1"), notes: "" }],
        findProvider: async () => ({ kind: "builtin", id: "nopi", name: "No pi" }),
      },
      registry: new StaticModelRegistry([{ provider: "nopi", id: "m-1" }]),
      credentials: inMemoryCredentialStore({ nopi: SECRET }),
      authContext: isolated,
    });
    expect(reasonOf(await source.check(pi("nopi/m-1")))).toBe("unknown-provider");
  });

  test("Model whose provider is not registered answers unknown-provider", async () => {
    const r = await sourceOver(undefined).check(pi("commandcode/gpt-6-sol"));
    expect(reasonOf(r)).toBe("unknown-provider");
  });

  test("Keyless provider is ready", async () => {
    const local = custom({
      id: "local",
      name: "Local",
      auth: "none",
      models: [{ id: "qwen", name: "Qwen", contextWindow: 1000, maxTokens: 100, reasoning: false }],
    });
    await seed(c, local, "local/qwen");
    expect(await c.source().check(pi("local/qwen"))).toEqual({
      ok: true,
      value: { provider: "local", modelId: "qwen" },
    });
  });

  test("Provider without a stored key answers no-credential", async () => {
    await seed(c, custom(), "commandcode/gpt-6-sol");
    expect(reasonOf(await c.source().check(pi("commandcode/gpt-6-sol")))).toBe("no-credential");
  });

  test("Edited provider applies at the next check", async () => {
    await seed(c, custom(), "commandcode/gpt-6-sol", SECRET);
    const source = c.source();
    expect((await source.check(pi("commandcode/gpt-6-sol"))).ok).toBe(true);
    const edited = await c.pools.editProvider(custom({ baseUrl: `${origin}/moved/v1` }));
    expect(edited.ok).toBe(true);
    expect((await source.check(pi("commandcode/gpt-6-sol"))).ok).toBe(true);
    await complete(source, "commandcode", "gpt-6-sol");
    expect(received.map((r) => r.path)).toEqual(["/moved/v1/chat/completions"]);
  });

  test("Removed provider is dropped from Models at the next check", async () => {
    await seed(c, custom(), "commandcode/gpt-6-sol", SECRET);
    await seed(c, custom({ id: "local", name: "Local", auth: "none" }), "local/gpt-6-sol");
    const source = c.source();
    expect((await source.check(pi("commandcode/gpt-6-sol"))).ok).toBe(true);
    expect((await source.check(pi("local/gpt-6-sol"))).ok).toBe(true);
    expect((await c.pools.removeOrchestratorModel("commandcode/gpt-6-sol")).ok).toBe(true);
    expect((await c.pools.removeProvider("commandcode")).ok).toBe(true);
    expect((await source.check(pi("local/gpt-6-sol"))).ok).toBe(true);
    expect(source.models().getModel("commandcode", "gpt-6-sol")).toBeUndefined();
    expect(source.models().getModel("local", "gpt-6-sol")).toBeDefined();
  });

  test("Model id containing a slash splits at the first slash only", async () => {
    const cc = custom({
      models: [
        {
          id: "deepseek/deepseek-v4-pro",
          name: "DeepSeek",
          contextWindow: 1000,
          maxTokens: 100,
          reasoning: false,
        },
      ],
    });
    await seed(c, cc, "commandcode/deepseek/deepseek-v4-pro", SECRET);
    const source = c.source();
    expect(await source.check(pi("commandcode/deepseek/deepseek-v4-pro"))).toEqual({
      ok: true,
      value: { provider: "commandcode", modelId: "deepseek/deepseek-v4-pro" },
    });
    await complete(source, "commandcode", "deepseek/deepseek-v4-pro");
    expect(received.map((r) => r.path)).toEqual(["/provider/v1/chat/completions"]);
  });

  test("Key never read back by a check", async () => {
    await seed(c, custom(), "commandcode/gpt-6-sol", SECRET);
    c.spans.length = 0;
    c.lines.length = 0;
    const r = await c.source().check(pi("commandcode/gpt-6-sol"));
    expect(JSON.stringify(r)).not.toContain(SECRET);
    expect(c.spans.join("\n")).not.toContain(SECRET);
    expect(c.lines.join("\n")).not.toContain(SECRET);
  });
});

describe("Malformed file fails the model check", () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "pi-model-source-"));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  test("a malformed credentials file rejects instead of answering no-credential", async () => {
    const path = join(dir, "orchestrator-credentials.json");
    const m = setup(fileCredentialStore(path));
    await seed(m, custom(), "commandcode/gpt-6-sol");
    await writeFile(path, "{not json");
    await expect(m.source().check(pi("commandcode/gpt-6-sol"))).rejects.toThrow();
  });
});
