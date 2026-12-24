import { describe, expect, test } from "bun:test";
import { idOf } from "../../../src/kernel/ids.ts";
import { ZERO_USAGE } from "../../../src/kernel/records.ts";
import {
  describeAgentSessionContract,
  type AgentSessionSubject,
} from "../../testing/agent-session.ts";
import { ScriptedAgentSession } from "./fake.ts";
import type {
  CreateSessionRequest,
  McpServerSpec,
  SessionConfinement,
  SessionUpdate,
} from "../../../src/ports/agent-session/port.ts";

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
    holdStarts: async () => void sessions.holdStarts(),
    finishTurn: async (id, usage) => sessions.finishTurn(id, usage),
    receivedInputs: (id) => sessions.delivered(id).map((d) => d.inputId),
    receivedPreambles: (id) => sessions.receivedPreambles(id),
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

// @ts-expect-error transport is required
const transportless: McpServerSpec = { name: "x", url: "https://x" };

describe("ScriptedAgentSession", () => {
  test("Session with stdio and HTTP MCP servers", async () => {
    const fake = new ScriptedAgentSession();
    const req = {
      ...request("s"),
      mcpServers: [
        {
          transport: "stdio",
          name: "docs",
          command: "/usr/local/bin/docs-mcp",
          args: ["--ro"],
          env: { DOCS_TOKEN: "t" },
        },
        { transport: "http", name: "sentry", url: "https://mcp.sentry.dev/mcp" },
      ] satisfies McpServerSpec[],
    };
    const handle = await fake.create(req);
    expect(handle.ok).toBe(true);
    expect(fake.requestOf(req.sessionId)?.mcpServers).toEqual(req.mcpServers);
    expect(await fake.state(req.sessionId)).toEqual({ ok: true, value: "idle" });
    expect(transportless.name).toBe("x");
  });

  test("Confinement is recorded", async () => {
    const fake = new ScriptedAgentSession();
    const confinement: SessionConfinement = {
      lockedPaths: ["/p"],
      scratch: "/p/.livespec/i/s",
      tmp: "/p/.livespec/i/s/tmp",
      writablePaths: ["/p/app/target"],
      writableFiles: ["/h/.cargo/.package-cache"],
    };
    const req = { ...request("s"), role: "scout", confinement } satisfies CreateSessionRequest;
    await fake.create(req);
    expect(fake.requestOf(req.sessionId)?.confinement).toEqual(confinement);
    const bare = { ...request("s2"), role: "scout" } satisfies CreateSessionRequest;
    expect((await fake.create(bare)).ok).toBe(true);
  });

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

  test("Excluded tools and preamble are recorded", async () => {
    const fake = new ScriptedAgentSession();
    const req = { ...request("s"), excludeTools: ["write"], preamble: "P" };
    await fake.create(req);
    await fake.deliver(req.sessionId, { inputId: i1, text: "a" });
    fake.finishTurn(req.sessionId);
    await fake.deliver(req.sessionId, { inputId: i2, text: "b" });
    expect(fake.requestOf(req.sessionId)?.excludeTools).toEqual(["write"]);
    expect(fake.receivedPreambles(req.sessionId)).toEqual(["P", undefined]);
  });

  test("Permission update", async () => {
    const fake = new ScriptedAgentSession();
    const req = request("s");
    await fake.create(req);
    const updates: SessionUpdate[] = [];
    fake.subscribe(req.sessionId, (u) => updates.push(u));
    const update: SessionUpdate = {
      kind: "permission",
      tool: "Edit file",
      toolKind: "edit",
      decision: "denied",
      reason: "outside-worktree",
    };
    fake.emit(req.sessionId, update);
    expect(updates).toEqual([update]);
  });

  test("Tool call update carries its diff", async () => {
    const fake = new ScriptedAgentSession();
    const req = request("s");
    await fake.create(req);
    const updates: SessionUpdate[] = [];
    fake.subscribe(req.sessionId, (u) => updates.push(u));
    const completed: SessionUpdate = {
      kind: "tool-call",
      name: "Edit a.ts",
      status: "completed",
      diffs: [{ path: "a.ts", oldText: "a", newText: "b" }],
      output: "ok",
    };
    const started: SessionUpdate = { kind: "tool-call", name: "Edit b.ts", status: "started" };
    fake.emit(req.sessionId, completed);
    fake.emit(req.sessionId, started);
    expect(updates).toEqual([completed, started]);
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
    Reflect.apply(Array.prototype.pop, fake.delivered(req.sessionId), []);
    expect(fake.delivered(req.sessionId)).toHaveLength(1);
  });

  test("same calls give same results", async () => {
    expect(await script()).toEqual(await script());
  });
});
