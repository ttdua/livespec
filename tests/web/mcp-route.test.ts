import { describe, expect, test } from "bun:test";
import { verifyFakes } from "./composition/verify-fakes.ts";
import type { Scope } from "@livespec/di";
import { idOf, type DomainEvent } from "@livespec/contracts";
import {
  InMemoryEventBus,
  InMemoryGit,
  ManualClock,
  noopLogger,
  SequentialIdGenerator,
} from "@livespec/contracts/fakes";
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

const MODULES = [
  forgeMigrations,
  projectsMigrations,
  docsMigrations,
  referencesMigrations,
  mcpMigrations,
  usageMigrations,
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
        locals: {} as { scope: Scope },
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
      resolve: (e) => serveMcp(e),
    });
  const get = () =>
    handle({
      event: {
        locals: {} as { scope: Scope },
        request: new Request("http://127.0.0.1/mcp", {
          method: "GET",
          headers: { authorization: `Bearer ${token.value}` },
        }),
        route: { id: "/mcp" },
      },
      resolve: (e) => serveMcp(e),
    });
  return { ts, app, tracer, rpc, get };
}

describe("/mcp route", () => {
  test("Listing over MCP", async () => {
    const { ts, app, rpc } = await setup();
    const response = await rpc("tools/list");
    expect(response.status).toBe(200);
    const body = (await response.json()) as { result: { tools: { name: string }[] } };
    expect(body.result.tools.map((t) => t.name).sort()).toEqual([
      "get_status",
      "read_forge",
      "read_item",
      "search_project",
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
    const body = (await response.json()) as {
      result: { isError?: boolean; content: { type: string; text: string }[] };
    };
    expect(body.result.isError).toBeFalsy();
    const data = JSON.parse(body.result.content[0]?.text ?? "null") as unknown;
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
});
