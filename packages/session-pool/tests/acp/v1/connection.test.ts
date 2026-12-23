import { afterEach, describe, expect, test } from "bun:test";
import { agent, ndJsonStream, RequestError, type AgentApp } from "@agentclientprotocol/sdk";
import {
  AcpRequestError,
  type AcpSessionProtocol,
  type AgentUpdate,
  type SteeringOutcome,
} from "../../../src/acp/protocol.ts";
import { connectV1 } from "../../../src/acp/v1/connection.ts";
import { steeringOutcome } from "../../../src/acp/v1/decode.ts";

const open: AcpSessionProtocol[] = [];
afterEach(() => {
  for (const c of open.splice(0)) c.dispose();
});

/** Connects the v1 client to an in-process agent app over byte pipes. */
function connect(app: AgentApp): AcpSessionProtocol {
  const toAgent = new TransformStream<Uint8Array, Uint8Array>();
  const toClient = new TransformStream<Uint8Array, Uint8Array>();
  app.connect(ndJsonStream(toClient.writable, toAgent.readable));
  const c = connectV1(toAgent.writable, toClient.readable);
  open.push(c);
  return c;
}

const base = () =>
  agent().onRequest("initialize", () => ({
    protocolVersion: 1,
    agentInfo: { name: "fake", version: "1" },
    agentCapabilities: { loadSession: true, mcpCapabilities: { http: true } },
    _meta: { steering: { supported: true } },
  }));

describe("ACP v1 connection", () => {
  test("initialize reads the agent's capabilities", async () => {
    let received: unknown;
    const app = agent().onRequest(
      "initialize",
      (p) => p,
      ({ params }) => {
        received = params;
        return { protocolVersion: 1, agentCapabilities: { sessionCapabilities: { resume: {} } } };
      },
    );
    const info = await connect(app).initialize();
    expect(received).toEqual({ protocolVersion: 1, clientCapabilities: {} });
    expect(info).toEqual({
      name: undefined,
      steering: false,
      loadSession: false,
      resume: true,
      close: false,
      mcpHttp: false,
    });
    expect((await connect(base()).initialize()).steering).toBe(true);
  });

  test("steering request carries the trace values and the idle opt-in", async () => {
    const seen: unknown[] = [];
    const app = base().onRequest(
      "_session/steering",
      (p) => p,
      ({ params }) => {
        seen.push(params);
        return { outcome: "injected" };
      },
    );
    const c = connect(app);
    await c.initialize();
    const outcome = await c.steer("s1", ["hello"], { "sentry-trace": "T" });
    expect(outcome).toBe("steered");
    expect(seen).toEqual([
      {
        sessionId: "s1",
        prompt: [{ type: "text", text: "hello" }],
        _meta: { "sentry-trace": "T", steering: { idleBehavior: "promptRequired" } },
      },
    ]);
  });

  test("steering opt-in is sent without trace values", async () => {
    const seen: unknown[] = [];
    const app = base().onRequest(
      "_session/steering",
      (p) => p,
      ({ params }) => {
        seen.push(params);
        return { outcome: "injected" };
      },
    );
    const c = connect(app);
    await c.initialize();
    await c.steer("s1", ["hello"], {});
    expect(seen).toEqual([
      {
        sessionId: "s1",
        prompt: [{ type: "text", text: "hello" }],
        _meta: { steering: { idleBehavior: "promptRequired" } },
      },
    ]);
  });

  test("real steering answers decode to the pool outcomes", () => {
    const cases: [unknown, SteeringOutcome | undefined][] = [
      [{ outcome: "injected" }, "steered"],
      [{ outcome: "promptRequired", reason: "noRunningTurn" }, "prompt-required"],
      [{ outcome: "promptRequired" }, "prompt-required"],
      [{ outcome: "promptRequired", reason: "somethingNew" }, "prompt-required"],
      [{ outcome: "startedNewTurn" }, "started-new-turn"],
      [{ outcome: "steered" }, undefined],
      [{ outcome: "prompt-required" }, undefined],
      [{}, undefined],
      [null, undefined],
      ["injected", undefined],
    ];
    for (const [answer, want] of cases) expect(steeringOutcome(answer)).toBe(want);
  });

  test("an unknown steering answer is a protocol error", async () => {
    const app = base().onRequest(
      "_session/steering",
      (p) => p,
      () => ({ outcome: "steered" }),
    );
    const c = connect(app);
    await c.initialize();
    const err = await c.steer("s1", ["x"], {}).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AcpRequestError);
  });

  test("a steering error keeps its JSON-RPC code", async () => {
    const app = base().onRequest(
      "_session/steering",
      (p) => p,
      () => {
        throw new RequestError(-32003, "busy");
      },
    );
    const c = connect(app);
    await c.initialize();
    const busy = await c.steer("s1", ["x"], {}).catch((e: unknown) => e);
    expect(busy instanceof AcpRequestError && busy.code).toBe(-32003);
    const plain = connect(base());
    await plain.initialize();
    const missing = await plain.steer("s1", ["x"], {}).catch((e: unknown) => e);
    expect(missing instanceof AcpRequestError && missing.code).toBe(-32601);
  });

  test("updates and permission requests reach their handlers", async () => {
    const app = base()
      .onRequest("session/new", () => ({ sessionId: "s1" }))
      .onRequest("session/prompt", async ({ client: c, params }) => {
        await c.notify("session/update", {
          sessionId: params.sessionId,
          update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "hi" } },
        });
        const answer = await c.request("session/request_permission", {
          sessionId: params.sessionId,
          toolCall: {
            toolCallId: "t1",
            title: "Edit a",
            kind: "edit",
            locations: [{ path: "/w/a" }],
            rawInput: { secret: "x" },
          },
          options: [{ optionId: "ok", name: "Allow", kind: "allow_once" }],
        });
        return {
          stopReason: answer.outcome.outcome === "selected" ? "end_turn" : "refusal",
          usage: { inputTokens: 3, outputTokens: 1, totalTokens: 4 },
        };
      });
    const c = connect(app);
    const updates: AgentUpdate[] = [];
    const asks: unknown[] = [];
    c.onUpdate((_, u) => updates.push(u));
    c.onPermission(async (_, ask) => {
      asks.push(ask);
      return { outcome: "selected", optionId: "ok" };
    });
    await c.initialize();
    await c.newSession({ cwd: "/w", mcpServers: [], meta: undefined });
    const answer = await c.prompt("s1", ["go"], {});
    expect(answer.stopReason).toBe("end_turn");
    expect(answer.response).toMatchObject({ usage: { inputTokens: 3 } });
    expect(updates).toEqual([{ kind: "message", text: "hi" }]);
    expect(asks).toEqual([
      {
        title: "Edit a",
        toolKind: "edit",
        locations: ["/w/a"],
        options: [{ id: "ok", kind: "allow_once" }],
      },
    ]);
  });

  test("Marked pi-acp chunk is a warning", async () => {
    const chunks = [
      {
        text: "dialog cancelled",
        _meta: { piAcp: { warning: "extension_ui_cancelled", method: "select" } },
      },
      { text: "hi" },
      { text: "odd marker", _meta: { piAcp: { warning: 1 } } },
    ];
    const app = base()
      .onRequest("session/new", () => ({ sessionId: "s1" }))
      .onRequest("session/prompt", async ({ client: c, params }) => {
        for (const { text, _meta } of chunks) {
          await c.notify("session/update", {
            sessionId: params.sessionId,
            update: {
              sessionUpdate: "agent_message_chunk",
              content: { type: "text", text },
              _meta,
            },
          });
        }
        return { stopReason: "end_turn" };
      });
    const c = connect(app);
    const updates: AgentUpdate[] = [];
    c.onUpdate((_, u) => updates.push(u));
    await c.initialize();
    await c.newSession({ cwd: "/w", mcpServers: [], meta: undefined });
    await c.prompt("s1", ["go"], {});
    expect(updates).toEqual([
      { kind: "warning", message: "dialog cancelled" },
      { kind: "message", text: "hi" },
      { kind: "message", text: "odd marker" },
    ]);
  });

  test("modes are decoded from session/new and set_mode is sent", async () => {
    const sent: unknown[] = [];
    const app = base()
      .onRequest("session/new", () => ({
        sessionId: "s1",
        modes: { currentModeId: "auto", availableModes: [{ id: "auto", name: "Auto" }] },
      }))
      .onRequest("session/set_mode", ({ params }) => {
        sent.push(params);
        return {};
      });
    const c = connect(app);
    await c.initialize();
    const opened = await c.newSession({ cwd: "/w", mcpServers: [], meta: undefined });
    expect(opened.mode).toEqual({ current: "auto", available: ["auto"] });
    await c.setMode("s1", "auto");
    expect(sent).toEqual([{ sessionId: "s1", modeId: "auto" }]);
    const plain = connect(base().onRequest("session/new", () => ({ sessionId: "s2" })));
    await plain.initialize();
    expect((await plain.newSession({ cwd: "/w", mcpServers: [], meta: undefined })).mode).toBe(
      undefined,
    );
  });

  test("MCP servers are mapped to ACP server types", async () => {
    let received: unknown;
    const app = base().onRequest("session/new", ({ params }) => {
      received = params;
      return { sessionId: "s1" };
    });
    const c = connect(app);
    await c.initialize();
    await c.newSession({
      cwd: "/w",
      meta: { piAcp: {} },
      mcpServers: [
        { transport: "stdio", name: "docs", command: "d", args: ["-x"], env: { K: "V" } },
        { transport: "http", name: "api", url: "http://a", headers: { H: "1" } },
      ],
    });
    expect(received).toEqual({
      cwd: "/w",
      _meta: { piAcp: {} },
      mcpServers: [
        { name: "docs", command: "d", args: ["-x"], env: [{ name: "K", value: "V" }] },
        { type: "http", name: "api", url: "http://a", headers: [{ name: "H", value: "1" }] },
      ],
    });
  });
});
