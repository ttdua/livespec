import { describe, expect, test } from "bun:test";
import { verifyFakes } from "./composition/verify-fakes.ts";
import { requestScope } from "./support/helpers.ts";
import { idOf, isRecord, type DomainEvent } from "@livespec/contracts";
import {
  InMemoryEventBus,
  InMemoryGit,
  ManualClock,
  noopLogger,
  SequentialIdGenerator,
} from "@livespec/contracts/fakes";
import { changesMigrations } from "@livespec/changes";
import { docsMigrations } from "@livespec/durable-docs";
import { forgeMigrations } from "@livespec/forge";
import { fakeForgeAdapters } from "@livespec/forge/testing";
import { recordingTracer } from "@livespec/mcp/testing";
import { mcpMigrations } from "@livespec/mcp/server";
import { projectsMigrations } from "@livespec/projects";
import { referencesMigrations } from "@livespec/references/server";
import { usageMigrations } from "@livespec/usage";
import { fakeItemSource } from "@livespec/references/testing";
import { transact } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import { createHandle } from "../../apps/web/src/lib/server/composition/request.ts";
import { serveMcp } from "../../apps/web/src/lib/server/mcp/serve.ts";
import {
  SessionTokensToken,
  type AppDatabase,
} from "../../apps/web/src/lib/server/composition/tokens.ts";
import { wireApp } from "../../apps/web/src/lib/server/composition/wire.ts";
import {
  McpOriginToken,
  SessionPoolToken,
} from "../../apps/web/src/lib/server/composition/tokens.ts";
import {
  bearerOf,
  createWorld,
  mainSessionOf,
  ScriptedAcpSessions,
  seedProject,
  startChange,
  until,
  wireSessions,
} from "./support/sessions.ts";

const MODULES = [
  forgeMigrations,
  projectsMigrations,
  docsMigrations,
  referencesMigrations,
  mcpMigrations,
  usageMigrations,
  changesMigrations,
];
const projectId = idOf("project", "p1");
const binding = {
  sessionId: idOf("session", "s1"),
  projectId,
  subject: { kind: "change", id: idOf("change", "c1") },
  role: "main",
  taskId: "t1",
} as const;

async function setup() {
  const ts = await createTestStore<AppDatabase>({ modules: MODULES });
  const clock = new ManualClock(new Date(0));
  const tracer = recordingTracer();
  const app = wireApp({
    bus: new InMemoryEventBus(),
    store: ts.db,
    clock,
    ids: new SequentialIdGenerator(),
    skills: { root: "/tmp/livespec-skills-unused", home: "/home/u" },
    logger: noopLogger,
    tracer,
    forge: fakeForgeAdapters(),
    git: new InMemoryGit(),
    ...verifyFakes(),
    referenceSources: [
      fakeItemSource("fake", {
        "change.created": () => [
          {
            op: "upsert",
            item: {
              kind: "change",
              id: "c1",
              version: 1,
              title: "Cache layer",
              path: "",
              text: "",
              state: "open",
              open: true,
              updatedAt: new Date(0),
            },
          },
        ],
      }),
    ],
  });
  const event: DomainEvent = {
    id: idOf("event", "e1"),
    type: "change.created",
    occurredAt: new Date(0),
    projectId,
    payload: { changeId: idOf("change", "c1"), name: "n" },
  };
  await transact(ts.db, clock, async (uow) => {
    uow.recordEvent(event);
  });
  const token = app.resolve(SessionTokensToken).issue(binding);
  if (!token.ok) throw new Error("token not issued");
  const handle = createHandle(() => app);
  const rpc = (method: string, params: unknown = {}) =>
    handle({
      event: {
        locals: {},
        request: new Request("http://127.0.0.1/mcp", {
          method: "POST",
          headers: {
            authorization: `Bearer ${token.value}`,
            "content-type": "application/json",
            accept: "application/json, text/event-stream",
          },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        }),
        route: { id: "/mcp" },
      },
      resolve: (e) => serveMcp({ locals: { scope: requestScope(e) }, request: e.request }),
    });
  const get = () =>
    handle({
      event: {
        locals: {},
        request: new Request("http://127.0.0.1/mcp", {
          method: "GET",
          headers: { authorization: `Bearer ${token.value}` },
        }),
        route: { id: "/mcp" },
      },
      resolve: (e) => serveMcp({ locals: { scope: requestScope(e) }, request: e.request }),
    });
  return { ts, app, tracer, rpc, get };
}

/** Reads `result` from a JSON-RPC response body. */
async function resultOf(response: Response): Promise<Readonly<Record<string, unknown>>> {
  const body: unknown = await response.json();
  if (!isRecord(body) || !isRecord(body.result)) throw new Error("expected a JSON-RPC result");
  return body.result;
}

function textOf(result: Readonly<Record<string, unknown>>): string {
  const first: unknown = Array.isArray(result.content) ? result.content[0] : undefined;
  if (!isRecord(first) || typeof first.text !== "string") throw new Error("expected text content");
  return first.text;
}

describe("/mcp route", () => {
  test("Listing over MCP", async () => {
    const { ts, app, rpc } = await setup();
    const response = await rpc("tools/list");
    expect(response.status).toBe(200);
    const result = await resultOf(response);
    const tools = Array.isArray(result.tools) ? result.tools : [];
    expect(tools.map((t) => (isRecord(t) ? String(t.name) : "")).toSorted()).toEqual([
      "acknowledge_message",
      "ask_question",
      "edit_spec_delta",
      "get_status",
      "hand_back_message",
      "next_phase",
      "read_forge",
      "read_item",
      "reply_to_request",
      "report_progress",
      "request_gate",
      "return_to_phase",
      "search_project",
      "write_change_document",
      "write_plan",
    ]);
    await app.dispose();
    await ts[Symbol.asyncDispose]();
  });

  test("Call over MCP and Span per call", async () => {
    const { ts, app, tracer, rpc } = await setup();
    const response = await rpc("tools/call", {
      name: "search_project",
      arguments: { query: "cache" },
    });
    const result = await resultOf(response);
    expect(result.isError).toBeFalsy();
    const data: unknown = JSON.parse(textOf(result));
    expect(JSON.stringify(data)).toContain("Cache layer");
    const span = tracer.spans.find((s) => s.name === "mcp.tool_call");
    expect(span?.attributes).toMatchObject({
      "mcp.tool": "search_project",
      "mcp.role": "main",
      "project.id": projectId,
      "mcp.outcome": "ok",
    });
    await app.dispose();
    await ts[Symbol.asyncDispose]();
  });

  test("GET through the route delegate answers 405", async () => {
    const { ts, app, get } = await setup();
    const response = await get();
    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("POST");
    await app.dispose();
    await ts[Symbol.asyncDispose]();
  });

  test("Token is refused after close", async () => {
    const world = await createWorld();
    const port = new ScriptedAcpSessions();
    const app = wireSessions(world, { agentSessions: port });
    try {
      const seeded = await seedProject(world, app);
      app.resolve(McpOriginToken).set("http://127.0.0.1:4321");
      const changeId = await startChange(app, seeded.projectId);
      const session = await mainSessionOf(app, changeId);
      if (session === undefined) throw new Error("no main session");
      await until(() => port.requestOf(session) !== undefined, "session created");
      const bearer = bearerOf(port.requestOf(session));
      const call = () =>
        createHandle(() => app)({
          event: {
            locals: {},
            request: new Request("http://127.0.0.1/mcp", {
              method: "POST",
              headers: {
                authorization: `Bearer ${bearer}`,
                "content-type": "application/json",
                accept: "application/json, text/event-stream",
              },
              body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
            }),
            route: { id: "/mcp" },
          },
          resolve: (e) => serveMcp({ locals: { scope: requestScope(e) }, request: e.request }),
        });
      expect((await call()).status).toBe(200);
      const closed = await app.resolve(SessionPoolToken).close(session);
      expect(closed.ok).toBe(true);
      const refused = await call();
      expect(refused.status).toBe(401);
      expect(refused.headers.get("www-authenticate")).toBe("Bearer");
    } finally {
      await app.dispose();
      await world.dispose();
    }
  });
});
