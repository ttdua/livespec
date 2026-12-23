import { expect, test } from "bun:test";
import {
  parseStoredAgent,
  parseStoredModel,
  parseStoredProvider,
} from "../../src/store/parse-stored.ts";

const agentRow = {
  id: "bad id",
  command: "claude",
  args: "[]",
  skill_delivery: "flag",
  session_limit: 1,
  enabled: 1,
  last_check: null,
};

test("a stored agent with an invalid id throws naming the agent", () => {
  expect(() => parseStoredAgent(agentRow)).toThrow("corrupt agent bad id: invalid agent id");
});

test("a stored model with an invalid agent id throws naming the model", () => {
  expect(() => parseStoredModel({ agent_id: "bad id", model_id: "m", data: "{}" })).toThrow(
    "corrupt model bad id/m: invalid agent id",
  );
});

test("a stored provider with a bad wire throws naming the provider", () => {
  const data = JSON.stringify({ kind: "custom", name: "X", wire: "grpc" });
  expect(() => parseStoredProvider({ id: "x", data })).toThrow("corrupt provider x");
});

test("a stored provider round-trips with its id", () => {
  const data = JSON.stringify({ kind: "builtin", name: "Anthropic" });
  expect(parseStoredProvider({ id: "anthropic", data })).toEqual({
    kind: "builtin",
    id: "anthropic",
    name: "Anthropic",
  });
});
