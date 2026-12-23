import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { idOf, type AgentId } from "@livespec/contracts";
import type { OrchestratorProvider } from "../../src/domain/orchestrator-providers.ts";
import {
  PI_AI_AGENT_ID,
  type OrchestratorModel,
  type WorkerAgent,
  type WorkerModel,
} from "../../src/domain/values.ts";
import type { PoolsRepository } from "../../src/server/ports.ts";

type Setup = () => Promise<{ repo: PoolsRepository; dispose: () => Promise<void> }>;

export const CLAUDE = idOf("agent", "claude-code");
export const CODEX = idOf("agent", "codex");
export const OPENROUTER_ID = "openrouter/meta/llama-4:free";

export function agentOf(id: AgentId, overrides: Partial<WorkerAgent> = {}): WorkerAgent {
  return {
    id,
    command: "claude",
    args: ["--acp"],
    skillDelivery: "flag",
    sessionLimit: 2,
    enabled: true,
    ...overrides,
  };
}

export function modelOf(
  agentId: AgentId,
  modelId: string,
  overrides: Partial<WorkerModel> = {},
): WorkerModel {
  return {
    ref: { agentId, modelId },
    enabled: false,
    available: true,
    thinkingLevels: ["low", "high"],
    cost: { input: 1.5 },
    ...overrides,
  };
}

export function orchestratorOf(modelId: string, notes = "default"): OrchestratorModel {
  return { ref: { agentId: PI_AI_AGENT_ID, modelId }, notes };
}

export const CUSTOM_PROVIDER: OrchestratorProvider = {
  kind: "custom",
  id: "commandcode",
  name: "Command Code",
  wire: "openai-completions",
  baseUrl: "https://api.commandcode.ai/provider/v1",
  headers: { "X-Org": "acme" },
  auth: "api-key",
  keyHeader: "authorization",
  models: [
    {
      id: "gpt-6-sol",
      name: "GPT 6 Sol",
      contextWindow: 1050000,
      maxTokens: 128000,
      reasoning: true,
    },
  ],
};
export const BUILTIN_PROVIDER: OrchestratorProvider = {
  kind: "builtin",
  id: "anthropic",
  name: "Anthropic",
};

export function poolsRepositoryContract(setup: Setup): void {
  describe("pools repository contract", () => {
    let repo: PoolsRepository;
    let dispose: () => Promise<void>;
    beforeEach(async () => {
      ({ repo, dispose } = await setup());
    });
    afterEach(async () => {
      await dispose();
    });

    test("orchestrator models insert, list and remove", async () => {
      const model = orchestratorOf("anthropic/claude-opus-5");
      expect(await repo.insertOrchestrator(model)).toEqual({ ok: true, value: undefined });
      expect(await repo.listOrchestrator()).toEqual([model]);
      expect(await repo.removeOrchestrator("anthropic/claude-opus-5")).toBe(true);
      expect(await repo.listOrchestrator()).toEqual([]);
      expect(await repo.removeOrchestrator("anthropic/claude-opus-5")).toBe(false);
    });

    test("a duplicate orchestrator model is refused with model-exists", async () => {
      await repo.insertOrchestrator(orchestratorOf("anthropic/claude-opus-5"));
      const again = await repo.insertOrchestrator(orchestratorOf("anthropic/claude-opus-5"));
      expect(again.ok).toBe(false);
      if (!again.ok) expect(again.error.code).toBe("model-exists");
    });

    test("providers insert, find, list, save and remove", async () => {
      expect(await repo.insertProvider(CUSTOM_PROVIDER)).toEqual({ ok: true, value: undefined });
      expect((await repo.insertProvider(BUILTIN_PROVIDER)).ok).toBe(true);
      expect(await repo.findProvider("commandcode")).toEqual(CUSTOM_PROVIDER);
      expect(await repo.findProvider("nothing")).toBeUndefined();
      expect(await repo.listProviders()).toEqual([BUILTIN_PROVIDER, CUSTOM_PROVIDER]);

      const renamed = { ...CUSTOM_PROVIDER, name: "Gateway" };
      await repo.saveProvider(renamed);
      expect(await repo.findProvider("commandcode")).toEqual(renamed);

      expect(await repo.removeProvider("commandcode")).toBe(true);
      expect(await repo.removeProvider("commandcode")).toBe(false);
      expect(await repo.listProviders()).toEqual([BUILTIN_PROVIDER]);
    });

    test("a duplicate provider is refused with provider-exists", async () => {
      await repo.insertProvider(CUSTOM_PROVIDER);
      const again = await repo.insertProvider({ ...CUSTOM_PROVIDER, name: "Other" });
      expect(again.ok).toBe(false);
      if (!again.ok) expect(again.error.code).toBe("provider-exists");
      expect(await repo.findProvider("commandcode")).toEqual(CUSTOM_PROVIDER);
    });

    test("saving an unknown provider does not create it", async () => {
      await repo.saveProvider(CUSTOM_PROVIDER);
      expect(await repo.listProviders()).toEqual([]);
    });

    test("agents insert, find and save, keeping lastCheck dates", async () => {
      const agent = agentOf(CLAUDE);
      expect((await repo.insertAgent(agent)).ok).toBe(true);
      expect(await repo.findAgent(CLAUDE)).toEqual(agent);
      expect(await repo.findAgent(CODEX)).toBeUndefined();

      const checked = agentOf(CLAUDE, {
        enabled: false,
        lastCheck: { ok: false, at: new Date(5000), code: "timeout", message: "no reply" },
      });
      await repo.saveAgent(checked);
      expect(await repo.findAgent(CLAUDE)).toEqual(checked);
      expect(await repo.listAgents()).toEqual([checked]);
    });

    test("a duplicate agent is refused with agent-exists", async () => {
      await repo.insertAgent(agentOf(CLAUDE));
      const again = await repo.insertAgent(agentOf(CLAUDE, { command: "other" }));
      expect(again.ok).toBe(false);
      if (!again.ok) expect(again.error.code).toBe("agent-exists");
    });

    test("saveModels upserts by ref and listModels filters by agent", async () => {
      await repo.insertAgent(agentOf(CLAUDE));
      await repo.insertAgent(agentOf(CODEX));
      await repo.saveModels([modelOf(CLAUDE, "a"), modelOf(CODEX, "b")]);
      await repo.saveModels([modelOf(CLAUDE, "a", { enabled: true })]);

      expect(await repo.listModels(CLAUDE)).toEqual([modelOf(CLAUDE, "a", { enabled: true })]);
      expect(await repo.listModels()).toHaveLength(2);
      expect(await repo.findModel({ agentId: CODEX, modelId: "b" })).toEqual(modelOf(CODEX, "b"));
      expect(await repo.findModel({ agentId: CODEX, modelId: "zz" })).toBeUndefined();
    });

    test("saving an unknown agent does not create it", async () => {
      await repo.saveAgent(agentOf(CODEX));
      expect(await repo.findAgent(CODEX)).toBeUndefined();
      expect(await repo.listAgents()).toEqual([]);
    });

    test("model ids with slashes, colons and spaces round-trip", async () => {
      await repo.insertOrchestrator(orchestratorOf(OPENROUTER_ID));
      expect((await repo.listOrchestrator())[0]?.ref.modelId).toBe(OPENROUTER_ID);

      await repo.insertAgent(agentOf(CLAUDE));
      const model = modelOf(CLAUDE, OPENROUTER_ID);
      await repo.saveModels([model]);
      expect(await repo.findModel(model.ref)).toEqual(model);
    });
  });
}
