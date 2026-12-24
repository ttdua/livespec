import { describe, expect, test } from "bun:test";
import { idOf, type CreateSessionRequest, type SessionUpdate } from "@livespec/contracts";
import { createFixtureAgent } from "../../../apps/web/src/lib/features/dev-fixture/server/fixture-agent.ts";

const S1 = idOf("session", "s1");
const request: CreateSessionRequest = {
  sessionId: S1,
  agentId: idOf("agent", "fixture-agent"),
  model: { agentId: idOf("agent", "fixture-agent"), modelId: "m" },
  effort: "high",
  cwd: "/fixture/c1",
  role: "main",
  tools: [],
  skillPaths: [],
  mcpServers: [],
};
const input = { inputId: idOf("input", "i1"), text: "go" };

describe("createFixtureAgent", () => {
  test("runs a turn for a delivered Input until finishTurn", async () => {
    const agent = createFixtureAgent();
    await agent.create(request);
    const seen: SessionUpdate["kind"][] = [];
    agent.subscribe(S1, (u) => seen.push(u.kind));
    expect(await agent.deliver(S1, input)).toEqual({ ok: true, value: "started" });
    agent.emit(S1, { kind: "message", text: "hello" });
    expect(await agent.state(S1)).toEqual({ ok: true, value: "running" });
    agent.finishTurn(S1);
    expect(await agent.state(S1)).toEqual({ ok: true, value: "idle" });
    expect(seen).toEqual(["turn-started", "message", "turn-ended"]);
  });

  test("disposeAll forgets the sessions, so the next app can resume them", async () => {
    const agent = createFixtureAgent();
    await agent.create(request);
    expect((await agent.resume({ ...request, agentSessionId: "a1" })).ok).toBe(false);
    await agent.disposeAll();
    expect((await agent.state(S1)).ok).toBe(false);
    expect((await agent.resume({ ...request, agentSessionId: "a1" })).ok).toBe(true);
  });
});
