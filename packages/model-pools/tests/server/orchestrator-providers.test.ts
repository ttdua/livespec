import { beforeEach, describe, expect, test } from "bun:test";
import type { CredentialStore } from "@earendil-works/pi-ai";
import {
  domainError,
  err,
  ok,
  type Logger,
  type Result,
  type Span,
  type SpanAttributes,
  type Tracer,
  type DomainError,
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
  staticBuiltinCatalog,
  staticModelUsage,
} from "../fakes/index.ts";
import type { ProviderModelCatalog } from "../../src/adapters/ports.ts";
import type { DiscoveredModel } from "../../src/index.ts";
import { createModelPools, type ModelPools } from "../../src/server/model-pools.ts";

const SECRET = "sk-SECRET-1";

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
    { id: "gpt-6-sol", name: "GPT", contextWindow: 1050000, maxTokens: 128000, reasoning: true },
  ],
};
const LOCAL = { ...CUSTOM, id: "local", name: "Local", auth: "none" };
const ANTHROPIC = { kind: "builtin", id: "anthropic", name: "Anthropic" };

type Recorded = { name: string; attributes: Record<string, string | number | boolean> };

type Ctx = {
  pools: ModelPools;
  spans: Recorded[];
  lines: string[];
  bus: InMemoryEventBus;
  credentials: CredentialStore;
  catalogCalls: number;
  catalogAnswer: Result<readonly DiscoveredModel[], DomainError<"discovery-failed">>;
  usage: Record<string, { id: string; name: string }[]>;
  repo: InMemoryPoolsRepository;
  make(credentials?: CredentialStore): ModelPools;
};

function setup(): Ctx {
  const spans: Recorded[] = [];
  const lines: string[] = [];
  const tracer: Tracer = {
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
  const bus = new InMemoryEventBus();
  const usage: Ctx["usage"] = {};
  const ctx = { spans, lines, bus, usage, catalogCalls: 0 } as unknown as Ctx;
  ctx.catalogAnswer = ok([{ id: "m-1", name: "M 1" }]);
  const catalog: ProviderModelCatalog = {
    list: async () => {
      ctx.catalogCalls += 1;
      return ctx.catalogAnswer;
    },
  };
  ctx.make = (credentials) => {
    ctx.credentials = credentials ?? inMemoryCredentialStore();
    ctx.repo = new InMemoryPoolsRepository();
    return createModelPools({
      repo: ctx.repo,
      probe: new ScriptedAgentProbe({}),
      registry: new StaticModelRegistry([
        { provider: "anthropic", id: "claude-opus-5", cost: { input: 3, output: 15 } },
      ]),
      limits: async () => ({ totalSessions: 8, shapingSessions: 2 }),
      clock: new ManualClock(new Date("2026-12-01T10:00:00Z")),
      logger,
      tracer,
      bus,
      ids: new SequentialIdGenerator(),
      credentials: ctx.credentials,
      catalog,
      usage: staticModelUsage(usage),
      builtin: staticBuiltinCatalog([
        { id: "anthropic", name: "Anthropic", models: [{ id: "claude-opus-5", name: "Opus" }] },
        { id: "openai", name: "OpenAI" },
      ]),
    });
  };
  ctx.pools = ctx.make();
  return ctx;
}

let c: Ctx;
beforeEach(() => {
  c = setup();
});

const codeOf = <T>(r: Result<T, DomainError<string>>): string | undefined =>
  r.ok ? undefined : r.error.code;
const issuePaths = (r: Result<unknown, DomainError<string>>): string[] =>
  r.ok ? [] : (r.error.details as { issues: { path: string }[] }).issues.map((i) => i.path);
const view = async (id: string): Promise<Record<string, unknown> | undefined> => {
  const found = (await c.pools.listProviders()).find((p) => p.id === id);
  return found && { ...found };
};
const modelIds = async (id: string): Promise<string[]> =>
  ((await view(id))?.models as readonly { id: string }[] | undefined)?.map((m) => m.id) ?? [];
const events = () => c.bus.published.map((e) => e.payload);

describe("provider registry", () => {
  test("Built-in provider is registered", async () => {
    expect((await c.pools.registerProvider(ANTHROPIC)).ok).toBe(true);
    expect(await view("anthropic")).toEqual({
      ...(ANTHROPIC as object),
      keyState: "not-set",
      poolModels: [],
    });
  });

  test("Custom provider is registered", async () => {
    await c.pools.registerProvider(CUSTOM);
    expect(await view("commandcode")).toEqual({ ...CUSTOM, keyState: "not-set", poolModels: [] });
  });

  test("Duplicate provider is refused", async () => {
    await c.pools.registerProvider(CUSTOM);
    const second = await c.pools.registerProvider({ ...CUSTOM, name: "Other" });
    expect(codeOf(second)).toBe("provider-exists");
    expect((await view("commandcode"))?.name).toBe("Command Code");
  });

  test("Invalid provider is refused", async () => {
    const r = await c.pools.registerProvider({ ...CUSTOM, id: "Command Code" });
    expect(codeOf(r)).toBe("invalid-provider");
    expect(issuePaths(r)).toContain("id");
  });

  test("Custom provider shadowing a built-in id is refused", async () => {
    const r = await c.pools.registerProvider({ ...CUSTOM, id: "openai" });
    expect(issuePaths(r)).toContain("id");
  });

  test("Unknown built-in provider is refused", async () => {
    const r = await c.pools.registerProvider({ kind: "builtin", id: "acme", name: "Acme" });
    expect(issuePaths(r)).toContain("id");
  });

  test("Provider is edited", async () => {
    await c.pools.registerProvider(CUSTOM);
    const r = await c.pools.editProvider({
      ...CUSTOM,
      baseUrl: "https://gw.example.com/v1",
      name: "Gateway",
    });
    expect(r.ok).toBe(true);
    const p = await view("commandcode");
    expect(p).toMatchObject({
      kind: "custom",
      baseUrl: "https://gw.example.com/v1",
      name: "Gateway",
    });
  });

  test("Invalid edit is refused and changes nothing", async () => {
    await c.pools.registerProvider(CUSTOM);
    const dup = CUSTOM.models[0];
    const r = await c.pools.editProvider({ ...CUSTOM, models: [dup, dup] });
    expect(issuePaths(r)).toContain("models.1.id");
    expect(await modelIds("commandcode")).toEqual(["gpt-6-sol"]);
  });

  test("Unknown provider is refused", async () => {
    expect(codeOf(await c.pools.editProvider(CUSTOM))).toBe("provider-not-found");
    expect(codeOf(await c.pools.removeProvider("nothing"))).toBe("provider-not-found");
  });

  test("Edit cannot change the kind", async () => {
    // A custom provider stored before pi-ai gained a built-in of the same id.
    await c.repo.insertProvider({ ...CUSTOM, id: "openai" } as never);
    const r = await c.pools.editProvider({ kind: "builtin", id: "openai", name: "OpenAI" });
    expect(codeOf(r)).toBe("invalid-provider");
    expect(issuePaths(r)).toContain("kind");
  });

  test("Edit keeps the key", async () => {
    await c.pools.registerProvider(CUSTOM);
    await c.pools.setProviderKey("commandcode", SECRET);
    await c.pools.editProvider({ ...CUSTOM, baseUrl: "https://gw.example.com/v1" });
    expect((await view("commandcode"))?.keyState).toBe("set");
  });

  test("Pool models are listed under their provider", async () => {
    await c.pools.registerProvider(CUSTOM);
    await c.pools.addOrchestratorModel("commandcode/gpt-6-sol");
    expect((await c.pools.listProviders())[0]?.poolModels.map((m) => m.ref.modelId)).toEqual([
      "commandcode/gpt-6-sol",
    ]);
  });

  test("builtinProviderChoices lists the catalog and findProvider reads one", async () => {
    expect(c.pools.builtinProviderChoices().map((p) => p.id)).toEqual(["anthropic", "openai"]);
    await c.pools.registerProvider(CUSTOM);
    expect((await c.pools.findProvider("commandcode"))?.id).toBe("commandcode");
    expect(await c.pools.findProvider("nothing")).toBeUndefined();
  });
});

describe("providers in use", () => {
  beforeEach(async () => {
    await c.pools.registerProvider(CUSTOM);
    await c.pools.addOrchestratorModel("commandcode/gpt-6-sol");
  });

  test("Used provider is not removed", async () => {
    const r = await c.pools.removeProvider("commandcode");
    expect(codeOf(r)).toBe("provider-in-use");
    expect(!r.ok && r.error.details).toEqual({ models: ["commandcode/gpt-6-sol"] });
    expect(await view("commandcode")).toBeDefined();
  });

  test("Dropping a used declared model is refused", async () => {
    const other = { ...CUSTOM.models[0], id: "gpt-6-luna" };
    const r = await c.pools.editProvider({ ...CUSTOM, models: [other] });
    expect(codeOf(r)).toBe("provider-in-use");
    expect(!r.ok && r.error.details).toEqual({ models: ["commandcode/gpt-6-sol"] });
    expect(await modelIds("commandcode")).toEqual(["gpt-6-sol"]);
  });

  test("Unused provider is removed together with its key", async () => {
    await c.pools.removeOrchestratorModel("commandcode/gpt-6-sol");
    await c.pools.setProviderKey("commandcode", SECRET);
    expect((await c.pools.removeProvider("commandcode")).ok).toBe(true);
    expect(await view("commandcode")).toBeUndefined();
    expect(await c.credentials.read("commandcode")).toBeUndefined();
  });

  test("Key delete failure after removal still succeeds and logs a keyless warning", async () => {
    const base = inMemoryCredentialStore({ commandcode: SECRET });
    const failing: CredentialStore = {
      ...base,
      delete: async () => {
        throw new Error(`disk full ${SECRET}`);
      },
    };
    c.pools = c.make(failing);
    await c.pools.registerProvider(CUSTOM);
    expect((await c.pools.removeProvider("commandcode")).ok).toBe(true);
    expect(await view("commandcode")).toBeUndefined();
    const warn = c.lines.find((l) => l.includes("orchestrator key delete failed"));
    expect(warn).toContain("commandcode");
    expect(c.lines.join("\n")).not.toContain(SECRET);
  });

  test("A slow key delete of a removed provider cannot delete a key set after re-registration", async () => {
    const base = inMemoryCredentialStore({ commandcode: SECRET });
    let release = (): void => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let deleteEntered = (): void => {};
    const entered = new Promise<void>((resolve) => {
      deleteEntered = resolve;
    });
    const slow: CredentialStore = {
      ...base,
      delete: async (id) => {
        deleteEntered();
        await gate;
        return base.delete(id);
      },
    };
    c.pools = c.make(slow);
    await c.pools.registerProvider(CUSTOM);
    const removing = c.pools.removeProvider("commandcode");
    await entered;
    const registering = c.pools.registerProvider(CUSTOM);
    const keying = c.pools.setProviderKey("commandcode", "sk-NEW");
    await new Promise((resolve) => setTimeout(resolve, 20));
    release();
    expect((await removing).ok).toBe(true);
    expect((await registering).ok).toBe(true);
    expect((await keying).ok).toBe(true);
    expect(await base.read("commandcode")).toEqual({ type: "api_key", key: "sk-NEW" });
  });
});

describe("provider keys", () => {
  beforeEach(async () => {
    await c.pools.registerProvider(CUSTOM);
  });

  test("Key is stored and cleared", async () => {
    await c.pools.setProviderKey("commandcode", SECRET);
    expect(await c.credentials.read("commandcode")).toEqual({ type: "api_key", key: SECRET });
    expect((await view("commandcode"))?.keyState).toBe("set");
    await c.pools.clearProviderKey("commandcode");
    expect(await c.credentials.read("commandcode")).toBeUndefined();
    expect((await view("commandcode"))?.keyState).toBe("not-set");
  });

  test("Unregistered provider takes no key", async () => {
    expect(codeOf(await c.pools.setProviderKey("nothing", SECRET))).toBe("provider-not-found");
    expect(codeOf(await c.pools.clearProviderKey("nothing"))).toBe("provider-not-found");
  });

  test("Empty key is refused at path key", async () => {
    const r = await c.pools.setProviderKey("commandcode", "");
    expect(codeOf(r)).toBe("invalid-provider");
    expect(issuePaths(r)).toContain("key");
    expect(await c.credentials.read("commandcode")).toBeUndefined();
  });

  test("Keyless provider takes no key and is not-needed", async () => {
    await c.pools.registerProvider(LOCAL);
    const r = await c.pools.setProviderKey("local", SECRET);
    expect(issuePaths(r)).toContain("key");
    expect(await c.credentials.read("local")).toBeUndefined();
    expect((await view("local"))?.keyState).toBe("not-needed");
  });

  test("Built-in provider reports key state", async () => {
    await c.pools.registerProvider(ANTHROPIC);
    expect((await view("anthropic"))?.keyState).toBe("not-set");
    await c.pools.setProviderKey("anthropic", SECRET);
    expect((await view("anthropic"))?.keyState).toBe("set");
  });

  test("Concurrent key sets for different providers both survive", async () => {
    await c.pools.registerProvider(ANTHROPIC);
    await Promise.all([
      c.pools.setProviderKey("commandcode", "k1"),
      c.pools.setProviderKey("anthropic", "k2"),
    ]);
    expect(await c.credentials.read("commandcode")).toEqual({ type: "api_key", key: "k1" });
    expect(await c.credentials.read("anthropic")).toEqual({ type: "api_key", key: "k2" });
  });

  test("A rejecting credential store makes keys, listing and discovery reject", async () => {
    const broken: CredentialStore = {
      read: async () => {
        throw new Error("malformed credentials file");
      },
      list: async () => {
        throw new Error("malformed credentials file");
      },
      modify: async () => {
        throw new Error("malformed credentials file");
      },
      delete: async () => {
        throw new Error("malformed credentials file");
      },
    };
    c.pools = c.make(broken);
    await c.pools.registerProvider(CUSTOM);
    await expect(c.pools.setProviderKey("commandcode", SECRET)).rejects.toThrow("malformed");
    await expect(c.pools.clearProviderKey("commandcode")).rejects.toThrow("malformed");
    await expect(c.pools.listProviders()).rejects.toThrow("malformed");
    await expect(c.pools.discoverProviderModels("commandcode")).rejects.toThrow("malformed");
  });
});

describe("keys stay secret", () => {
  test("Key never read back", async () => {
    await c.pools.registerProvider(CUSTOM);
    await c.pools.setProviderKey("commandcode", SECRET);
    const listing = await c.pools.listProviders();
    await c.pools.discoverProviderModels("commandcode");
    expect(listing[0]?.keyState).toBe("set");
    expect(JSON.stringify(listing)).not.toContain(SECRET);
    expect(c.lines.join("\n")).not.toContain(SECRET);
    expect(JSON.stringify(c.spans)).not.toContain(SECRET);
  });

  test("Key never appears in a refusal", async () => {
    await c.pools.registerProvider(CUSTOM);
    await c.pools.setProviderKey("commandcode", SECRET);
    const refused = await c.pools.setProviderKey("nothing", SECRET);
    c.catalogAnswer = err(
      domainError("discovery-failed", "http 401", { reason: "http-status", status: 401 }),
    );
    const failed = await c.pools.discoverProviderModels("commandcode");
    expect(codeOf(refused)).toBe("provider-not-found");
    expect(codeOf(failed)).toBe("discovery-failed");
    expect(JSON.stringify([refused, failed])).not.toContain(SECRET);
    expect(c.lines.join("\n")).not.toContain(SECRET);
    expect(JSON.stringify(c.spans)).not.toContain(SECRET);
  });
});

describe("discovery", () => {
  test("Unknown provider", async () => {
    expect(codeOf(await c.pools.discoverProviderModels("nothing"))).toBe("provider-not-found");
  });

  test("Without a key the catalog is not called", async () => {
    await c.pools.registerProvider(CUSTOM);
    expect(codeOf(await c.pools.discoverProviderModels("commandcode"))).toBe("no-credential");
    expect(c.catalogCalls).toBe(0);
  });

  test("Custom provider with a key goes through the catalog", async () => {
    await c.pools.registerProvider(CUSTOM);
    await c.pools.setProviderKey("commandcode", SECRET);
    const r = await c.pools.discoverProviderModels("commandcode");
    expect(r.ok && r.value.map((m) => m.id)).toEqual(["m-1"]);
    expect(c.catalogCalls).toBe(1);
  });

  test("Keyless custom provider needs no key", async () => {
    await c.pools.registerProvider(LOCAL);
    expect((await c.pools.discoverProviderModels("local")).ok).toBe(true);
  });

  test("Built-in discovery uses the catalog without a request", async () => {
    await c.pools.registerProvider(ANTHROPIC);
    const r = await c.pools.discoverProviderModels("anthropic");
    expect(r.ok && r.value.map((m) => m.id)).toEqual(["claude-opus-5"]);
    expect(c.catalogCalls).toBe(0);
  });

  test("Discovery publishes nothing", async () => {
    await c.pools.registerProvider(CUSTOM);
    await c.pools.setProviderKey("commandcode", SECRET);
    const before = events().length;
    await c.pools.discoverProviderModels("commandcode");
    expect(events().length).toBe(before);
  });
});

describe("tracing and events", () => {
  test("Provider key command is traced", async () => {
    await c.pools.registerProvider(CUSTOM);
    await c.pools.setProviderKey("commandcode", SECRET);
    const spans = c.spans.filter((s) => s.name === "pools.set-provider-key");
    expect(spans).toEqual([
      { name: "pools.set-provider-key", attributes: { "provider.id": "commandcode" } },
    ]);
  });

  test("Refusal records error.code and register records provider.id", async () => {
    await c.pools.setProviderKey("nothing", SECRET);
    await c.pools.registerProvider(CUSTOM);
    expect(c.spans.find((s) => s.name === "pools.set-provider-key")?.attributes["error.code"]).toBe(
      "provider-not-found",
    );
    expect(
      c.spans.find((s) => s.name === "pools.register-provider")?.attributes["provider.id"],
    ).toBe("commandcode");
  });

  test("Every provider command opens its span", async () => {
    await c.pools.registerProvider(CUSTOM);
    await c.pools.editProvider(CUSTOM);
    await c.pools.setProviderKey("commandcode", "k");
    await c.pools.clearProviderKey("commandcode");
    await c.pools.discoverProviderModels("commandcode");
    await c.pools.removeProvider("commandcode");
    const names = new Set(c.spans.map((s) => s.name));
    for (const n of [
      "register-provider",
      "edit-provider",
      "set-provider-key",
      "clear-provider-key",
      "discover-provider-models",
      "remove-provider",
    ]) {
      expect(names.has(`pools.${n}`)).toBe(true);
    }
  });

  test("Provider commands publish five events without a model id", async () => {
    await c.pools.registerProvider(CUSTOM);
    await c.pools.setProviderKey("commandcode", SECRET);
    await c.pools.clearProviderKey("commandcode");
    await c.pools.editProvider({ ...CUSTOM, name: "Gateway" });
    await c.pools.removeProvider("commandcode");
    expect(events()).toEqual(Array.from({ length: 5 }, () => ({ scope: "orchestrator" })));
  });

  test("Refused provider commands publish nothing", async () => {
    await c.pools.registerProvider(CUSTOM);
    const before = events().length;
    await c.pools.registerProvider(CUSTOM);
    await c.pools.setProviderKey("commandcode", "");
    await c.pools.removeProvider("nothing");
    expect(events().length).toBe(before);
  });
});
