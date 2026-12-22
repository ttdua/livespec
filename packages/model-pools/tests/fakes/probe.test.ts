import { describe, expect, test } from "bun:test";
import { domainError, err, idOf, ok } from "@livespec/contracts";
import type { WorkerAgent } from "../../src/domain/values.ts";
import { ScriptedAgentProbe } from "./probe.ts";

const agentOf = (id: string): WorkerAgent => ({
  id: idOf("agent", id),
  command: "x",
  args: [],
  skillDelivery: "flag",
  sessionLimit: 1,
  enabled: true,
});

describe("ScriptedAgentProbe", () => {
  test("answers per agent id and records calls", async () => {
    const report = { models: [{ id: "a/b", thinkingLevels: ["low"] }] };
    const probe = new ScriptedAgentProbe({
      pi: ok(report),
      bad: err(domainError("timeout", "slow")),
    });
    expect(await probe.check(agentOf("pi"), { timeoutMs: 5 })).toEqual(ok(report));
    const bad = await probe.check(agentOf("bad"));
    expect(bad.ok === false && bad.error.code).toBe("timeout");
    expect(probe.calls.map((c) => c.agent.id)).toEqual([idOf("agent", "pi"), idOf("agent", "bad")]);
    expect(probe.calls[0]?.options).toEqual({ timeoutMs: 5 });
  });

  test("unscripted agent is a protocol error", async () => {
    const result = await new ScriptedAgentProbe({}).check(agentOf("none"));
    expect(result.ok === false && result.error.code).toBe("protocol-error");
  });
});
