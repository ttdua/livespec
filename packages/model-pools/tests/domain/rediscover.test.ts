import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { rediscover } from "../../src/domain/rediscover.ts";
import type {
  ModelRegistry,
  ProbeReport,
  RegistryEntry,
  WorkerModel,
} from "../../src/domain/values.ts";

const pi = idOf("agent", "pi");
const other = idOf("agent", "claude");

function registryOf(entries: readonly RegistryEntry[]): ModelRegistry {
  return {
    lookup: (id) => entries.find((e) => `${e.provider}/${e.id}` === id),
  };
}

const EMPTY: ModelRegistry = registryOf([]);

function report(models: ProbeReport["models"]): ProbeReport {
  return { models };
}

function model(modelId: string, overrides: Partial<WorkerModel> = {}): WorkerModel {
  return {
    ref: { agentId: pi, modelId },
    enabled: true,
    available: true,
    thinkingLevels: ["low"],
    cost: {},
    ...overrides,
  };
}

describe("rediscover", () => {
  test("a new model is disabled and available, with registry cost and seeded trait", () => {
    const registry = registryOf([
      {
        provider: "openai",
        id: "gpt-6",
        cost: { input: 2, output: 8 },
        supportsMidConvoEffort: true,
      },
    ]);
    const [m] = rediscover(
      [],
      pi,
      report([{ id: "openai/gpt-6", thinkingLevels: ["low", "high"] }]),
      registry,
    );
    expect(m?.enabled).toBe(false);
    expect(m?.available).toBe(true);
    expect(m?.tier).toBeUndefined();
    expect(m?.scores).toBeUndefined();
    expect(m?.cost).toEqual({ input: 2, output: 8 });
    expect(m?.breaksCache).toBe(false);
    expect(m?.breaksCacheSource).toBe("seed");
    expect(m?.thinkingLevels).toEqual(["low", "high"]);
  });

  test("a kept model keeps its edits and only its levels change", () => {
    const current = [
      model("openai/gpt-6", {
        tier: "deep",
        tierSource: "decider",
        cost: { input: 9 },
        breaksCache: true,
        breaksCacheSource: "seed",
      }),
    ];
    const registry = registryOf([
      { provider: "openai", id: "gpt-6", supportsMidConvoEffort: true },
    ]);
    const [m] = rediscover(
      current,
      pi,
      report([{ id: "openai/gpt-6", thinkingLevels: ["low", "high"] }]),
      registry,
    );
    expect(m?.tier).toBe("deep");
    expect(m?.enabled).toBe(true);
    expect(m?.cost).toEqual({ input: 9 });
    expect(m?.breaksCache).toBe(true);
    expect(m?.breaksCacheSource).toBe("seed");
    expect(m?.thinkingLevels).toEqual(["low", "high"]);
  });

  test("a missing model is kept as unavailable with its attributes", () => {
    const current = [model("openai/gpt-6", { tier: "deep", tierSource: "user" })];
    const [m] = rediscover(current, pi, report([]), EMPTY);
    expect(m?.available).toBe(false);
    expect(m?.enabled).toBe(true);
    expect(m?.tier).toBe("deep");
  });

  test("a returning model becomes available again", () => {
    const current = [model("openai/gpt-6", { available: false, tier: "deep", enabled: true })];
    const [m] = rediscover(
      current,
      pi,
      report([{ id: "openai/gpt-6", thinkingLevels: ["low"] }]),
      EMPTY,
    );
    expect(m?.available).toBe(true);
    expect(m?.tier).toBe("deep");
    expect(m?.enabled).toBe(true);
  });

  test("duplicate ids in the report give one model", () => {
    const result = rediscover(
      [],
      pi,
      report([
        { id: "openai/gpt-6", thinkingLevels: ["low"] },
        { id: "openai/gpt-6", thinkingLevels: ["low"] },
      ]),
      EMPTY,
    );
    expect(result.filter((m) => m.ref.modelId === "openai/gpt-6")).toHaveLength(1);
  });

  test("the whole model id is passed to lookup", () => {
    const seen: string[] = [];
    const registry: ModelRegistry = {
      lookup: (id) => {
        seen.push(id);
        return undefined;
      },
    };
    rediscover(
      [],
      pi,
      report([{ id: "openrouter/meta/llama-4:free", thinkingLevels: ["low"] }]),
      registry,
    );
    expect(seen).toContain("openrouter/meta/llama-4:free");
  });

  test("models of other agents are returned unchanged", () => {
    const foreign: WorkerModel = {
      ref: { agentId: other, modelId: "anthropic/claude-sonnet-5" },
      enabled: true,
      available: true,
      thinkingLevels: ["low"],
      cost: { input: 3 },
      tier: "frontier",
      tierSource: "user",
    };
    const result = rediscover(
      [foreign],
      pi,
      report([{ id: "openai/gpt-6", thinkingLevels: ["low"] }]),
      EMPTY,
    );
    expect(result).toContainEqual(foreign);
  });

  test("a discovered model with no registry entry is unset", () => {
    const [m] = rediscover(
      [],
      pi,
      report([{ id: "local/qwen", thinkingLevels: ["low", "high"] }]),
      EMPTY,
    );
    expect(m?.ref.modelId).toBe("local/qwen");
    expect(m?.enabled).toBe(false);
    expect(m?.available).toBe(true);
    expect(m?.tier).toBeUndefined();
    expect(m?.scores).toBeUndefined();
    expect(m?.cost).toEqual({});
    expect(m?.breaksCache).toBeUndefined();
    expect(m?.sessionLimit).toBeUndefined();
    expect(m?.thinkingLevels).toEqual(["low", "high"]);
  });
});
