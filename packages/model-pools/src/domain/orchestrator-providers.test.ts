import { describe, expect, test } from "bun:test";
import {
  decideAddOrchestratorModel,
  decideEditProvider,
  decideRemoveProvider,
  splitOrchestratorModelId,
  type OrchestratorProvider,
} from "./orchestrator-providers.ts";
import { PI_AI_AGENT_ID, type OrchestratorModel } from "./values.ts";

const pooled = (modelId: string): OrchestratorModel => ({
  ref: { agentId: PI_AI_AGENT_ID, modelId },
  notes: "",
});

const sol = { id: "gpt-6-sol", name: "Sol", contextWindow: 1, maxTokens: 1, reasoning: true };
const luna = { ...sol, id: "gpt-6-luna", name: "Luna" };

const custom = (models = [sol]): OrchestratorProvider => ({
  kind: "custom",
  id: "commandcode",
  name: "Command Code",
  wire: "openai-completions",
  baseUrl: "https://api.commandcode.ai/provider/v1",
  headers: {},
  auth: "api-key",
  keyHeader: "authorization",
  models,
});
const builtin: OrchestratorProvider = { kind: "builtin", id: "anthropic", name: "Anthropic" };

describe("splitOrchestratorModelId", () => {
  test("splits at the first slash only", () => {
    expect(splitOrchestratorModelId("commandcode/deepseek/deepseek-v4-pro")).toEqual({
      provider: "commandcode",
      id: "deepseek/deepseek-v4-pro",
    });
  });

  test("no slash is undefined", () => {
    expect(splitOrchestratorModelId("x")).toBeUndefined();
    expect(splitOrchestratorModelId("x/")).toBeUndefined();
    expect(splitOrchestratorModelId("/x")).toBeUndefined();
  });
});

describe("decideAddOrchestratorModel", () => {
  const serves = (id: string) => id === "anthropic/claude-opus-5";
  const decide = (modelId: string, pool: OrchestratorModel[] = []) =>
    decideAddOrchestratorModel(modelId, [custom(), builtin], pool, serves);
  const code = (r: ReturnType<typeof decide>) => (r.ok ? "ok" : r.error.code);

  test("an unregistered provider is refused", () => {
    expect(code(decide("nothing/x"))).toBe("unknown-provider");
    expect(code(decide("noslash"))).toBe("unknown-provider");
  });

  test("a custom provider must declare the model", () => {
    expect(code(decide("commandcode/gpt-6-sol"))).toBe("ok");
    expect(code(decide("commandcode/other"))).toBe("unknown-model");
  });

  test("a built-in provider defers to the catalog", () => {
    expect(code(decide("anthropic/claude-opus-5"))).toBe("ok");
    expect(code(decide("anthropic/nope"))).toBe("unknown-model");
  });

  test("a listed model is refused", () => {
    expect(code(decide("commandcode/gpt-6-sol", [pooled("commandcode/gpt-6-sol")]))).toBe(
      "model-exists",
    );
  });
});

describe("decideRemoveProvider", () => {
  test("names the pool models of the provider", () => {
    const r = decideRemoveProvider("commandcode", [
      pooled("commandcode/gpt-6-sol"),
      pooled("anthropic/claude-opus-5"),
    ]);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.code).toBe("provider-in-use");
      expect(r.error.details?.["models"]).toEqual(["commandcode/gpt-6-sol"]);
    }
  });

  test("an unused provider may go", () => {
    expect(decideRemoveProvider("commandcode", [pooled("anthropic/x")]).ok).toBe(true);
  });
});

describe("decideEditProvider", () => {
  const pool = [pooled("commandcode/gpt-6-sol")];

  test("dropping a used declared model is refused", () => {
    const r = decideEditProvider(custom([luna]), pool);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.details?.["models"]).toEqual(["commandcode/gpt-6-sol"]);
  });

  test("keeping it, or editing a built-in, is allowed", () => {
    expect(decideEditProvider(custom([sol, luna]), pool).ok).toBe(true);
    expect(decideEditProvider(builtin, [pooled("anthropic/x")]).ok).toBe(true);
  });
});
