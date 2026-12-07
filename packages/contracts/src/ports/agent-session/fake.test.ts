import { describe, expect, test } from "bun:test";
import { idOf } from "../../kernel/ids.ts";
import { ZERO_USAGE } from "../../kernel/records.ts";
import {
  describeAgentSessionContract,
  type AgentSessionSubject,
} from "../../testing/agent-session.ts";
import { ScriptedAgentSession } from "./fake.ts";
import type { CreateSessionRequest, SessionUpdate } from "./port.ts";

function request(id: string): CreateSessionRequest {
  return {
    sessionId: idOf("session", id),
    agentId: idOf("agent", "agent-a"),
    model: { agentId: idOf("agent", "agent-a"), modelId: "model-1" },
    effort: "medium",
    cwd: "/work",
    role: "implementer",
    tools: [],
    skillPaths: [],
    mcpServers: [],
  };
}

function subject(): AgentSessionSubject {
  const sessions = new ScriptedAgentSession();
  return {
    sessions,
    request,
    finishTurn: async (id, usage) => sessions.finishTurn(id, usage),
    receivedInputs: (id) => sessions.delivered(id).map((d) => d.inputId),
  };
}

describeAgentSessionContract("ScriptedAgentSession", subject);

const i1 = idOf("input", "input-1");
const i2 = idOf("input", "input-2");

async function script(): Promise<{ results: unknown[]; updates: SessionUpdate[] }> {
  const fake = new ScriptedAgentSession();
  const req = request("s");
  const updates: SessionUpdate[] = [];
  const results: unknown[] = [await fake.create(req)];
  fake.subscribe(req.sessionId, (u) => updates.push(u));
  results.push(await fake.deliver(req.sessionId, { inputId: i1, text: "a" }));
  fake.emit(req.sessionId, { kind: "message", text: "hi" });
  fake.finishTurn(req.sessionId);
  results.push(await fake.state(req.sessionId));
  return { results, updates };
}

describe("ScriptedAgentSession", () => {
  test("delivered Inputs are recorded", async () => {
    const fake = new ScriptedAgentSession();
    const req = request("s");
    await fake.create(req);
    await fake.deliver(req.sessionId, { inputId: i1, text: "a" });
    await fake.deliver(req.sessionId, { inputId: i2, text: "b" });
    await fake.deliver(req.sessionId, { inputId: i1, text: "a" });
    expect(fake.delivered(req.sessionId)).toEqual([
      { inputId: i1, text: "a" },
      { inputId: i2, text: "b" },
    ]);
  });

  test("finishTurn without usage reports zero usage", async () => {
    const fake = new ScriptedAgentSession();
    const req = request("s");
    await fake.create(req);
    const updates: SessionUpdate[] = [];
    fake.subscribe(req.sessionId, (u) => updates.push(u));
    await fake.deliver(req.sessionId, { inputId: i1, text: "a" });
    fake.finishTurn(req.sessionId);
    expect(updates.at(-1)).toEqual({ kind: "turn-ended", reason: "completed", usage: ZERO_USAGE });
  });

  test("unsubscribe stops updates", async () => {
    const fake = new ScriptedAgentSession();
    const req = request("s");
    await fake.create(req);
    const updates: SessionUpdate[] = [];
    const off = fake.subscribe(req.sessionId, (u) => updates.push(u));
    off();
    fake.emit(req.sessionId, { kind: "message", text: "x" });
    expect(updates).toEqual([]);
  });

  test("returned deliveries are copies", async () => {
    const fake = new ScriptedAgentSession();
    const req = request("s");
    await fake.create(req);
    await fake.deliver(req.sessionId, { inputId: i1, text: "a" });
    (fake.delivered(req.sessionId) as unknown[]).pop();
    expect(fake.delivered(req.sessionId)).toHaveLength(1);
  });

  test("same calls give same results", async () => {
    expect(await script()).toEqual(await script());
  });
});
