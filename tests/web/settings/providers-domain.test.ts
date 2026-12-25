import { expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import type { ProviderView } from "@livespec/model-pools";
import {
  availableBuiltins,
  discoveredAction,
  nameAfterChoice,
  poolModelName,
} from "../../../apps/web/src/lib/features/settings/domain/providers.ts";

const choices = [
  { id: "anthropic", name: "Anthropic" },
  { id: "openai", name: "OpenAI" },
];
const pool = (modelId: string) => ({
  ref: { agentId: idOf("agent", "pi-ai"), modelId },
  notes: "",
});

const builtin: ProviderView = {
  kind: "builtin",
  id: "anthropic",
  name: "Anthropic",
  keyState: "not-set",
  poolModels: [pool("anthropic/claude")],
};
const custom: ProviderView = {
  kind: "custom",
  id: "gateway",
  name: "Gateway",
  wire: "openai-completions",
  baseUrl: "https://gw.example.com/v1",
  headers: {},
  auth: "api-key",
  keyHeader: "authorization",
  models: ["m-1", "m-2"].map((id) => ({
    id,
    name: id,
    contextWindow: 1,
    maxTokens: 1,
    reasoning: false,
  })),
  keyState: "set",
  poolModels: [pool("gateway/m-1")],
};

test("listed built-in providers are not offered, except the one being chosen", () => {
  expect(availableBuiltins(choices, [builtin])).toEqual([{ id: "openai", name: "OpenAI" }]);
  expect(availableBuiltins(choices, [builtin], "anthropic")).toEqual(choices);
});

test("the name follows the choice until the user typed one", () => {
  expect(nameAfterChoice("Anthropic", choices, "openai")).toBe("OpenAI");
  expect(nameAfterChoice("", choices, "openai")).toBe("OpenAI");
  expect(nameAfterChoice("Mine", choices, "openai")).toBe("Mine");
});

test("a discovered model is added, declared first, or already in the pool", () => {
  expect(discoveredAction(builtin, "claude")).toBe("in-pool");
  expect(discoveredAction(builtin, "other")).toBe("add");
  expect(discoveredAction(custom, "m-1")).toBe("in-pool");
  expect(discoveredAction(custom, "m-2")).toBe("add");
  expect(discoveredAction(custom, "m-3")).toBe("declare");
});

test("a pool model is named without its provider, slashes of its own kept", () => {
  expect(poolModelName("gateway", "gateway/org/m-1")).toBe("org/m-1");
});
