import { expect, test } from "bun:test";
import { parseStoredAgent, parseStoredModel } from "./parse-stored.ts";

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
