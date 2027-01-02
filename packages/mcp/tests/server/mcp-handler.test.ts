import { afterEach, describe, expect, test } from "bun:test";
import { domainError, err, idOf, isRecord, ok } from "@livespec/contracts";
import { ManualClock } from "@livespec/contracts/fakes";
import * as v from "valibot";
import type { SessionBinding } from "../../src/domain/binding.ts";
import { defineTool } from "../../src/domain/tool.ts";
import { createToolRegistry } from "../../src/services/registry.ts";
import { createSessionTokens } from "../../src/services/session-tokens.ts";
import { createToolCalls } from "../../src/services/tool-calls.ts";
import { RecordingAuditLog } from "../testing/recording-audit-log.ts";
import { recordingLogger, recordingTracer } from "../testing/recording.ts";
import { connectMcpClient } from "../testing/http-client.ts";
import { createMcpHandler } from "../../src/server/mcp-handler.ts";

const binding = (role: SessionBinding["role"]): SessionBinding => ({
  sessionId: idOf("session", `s-${role}`),
  projectId: idOf("project", "p1"),
  subject: { kind: "change", id: idOf("change", "c1") },
  role,
  taskId: "t1",
});

const clients: Awaited<ReturnType<typeof connectMcpClient>>[] = [];
afterEach(async () => {
  for (const client of clients.splice(0)) await client.close();
});

function setup() {
  const registry = createToolRegistry();
  registry.register(
    defineTool({
      name: "echo_items",
      description: "Echo items",
      roles: ["main", "shaping"],
      args: v.strictObject({ query: v.string() }),
      run: async () => ok([{ id: "c1" }]),
    }),
  );
  registry.register(
    defineTool({
      name: "get_obj",
      description: "Object",
      roles: ["main"],
      args: v.strictObject({}),
      run: async () => ok({ a: 1 }),
    }),
  );
  registry.register(
    defineTool({
      name: "fails",
      description: "Fails",
      roles: ["main"],
      args: v.strictObject({}),
      run: async () => err(domainError("not-found", "nothing here")),
    }),
  );
  registry.register(
    defineTool({
      name: "incomplete",
      description: "Incomplete",
      roles: ["main"],
      args: v.strictObject({}),
      run: async () =>
        err(domainError("phase-incomplete", "the phase is incomplete", { issues: ["a"] })),
    }),
  );
  registry.register(
    defineTool({
      name: "submit_finding",
      description: "Finding",
      roles: ["reviewer"],
      args: v.strictObject({}),
      run: async () => ok(null),
    }),
  );
  const tokens = createSessionTokens();
  const audit = new RecordingAuditLog();
  const logger = recordingLogger();
  const calls = createToolCalls({
    registry,
    audit,
    logger,
    tracer: recordingTracer(),
    clock: new ManualClock(new Date(0)),
  });
  const handler = createMcpHandler({ tokens, registry, calls, logger });
  const issue = (role: SessionBinding["role"]) => {
    const r = tokens.issue(binding(role));
    if (!r.ok) throw new Error("issue failed");
    return r.value;
  };
  const connect = async (token: string) => {
    const client = await connectMcpClient(handler, token);
    clients.push(client);
    return client;
  };
  const post = (headers: Record<string, string> = {}, body: string = LIST) =>
    handler(
      new Request("http://127.0.0.1/mcp", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          ...headers,
        },
        body,
      }),
    );
  return { registry, tokens, audit, logger, handler, issue, connect, post };
}

const LIST = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" });

describe("MCP endpoint authentication", () => {
  test("Request without a valid token", async () => {
    const s = setup();
    const revoked = s.issue("shaping");
    s.tokens.revoke(binding("shaping").sessionId);
    const secret = "never-issued-token-value";
    const cases: Record<string, string>[] = [
      {},
      { authorization: `Bearer ${secret}` },
      { authorization: `Bearer ${revoked}` },
    ];
    for (const headers of cases) {
      const res = await s.post(headers);
      expect(res.status).toBe(401);
      expect(res.headers.get("www-authenticate")).toBe("Bearer");
    }
    expect(s.audit.records).toEqual([]);
    const logged = JSON.stringify(s.logger.logs);
    expect(logged).not.toContain(secret);
    expect(logged).not.toContain(revoked);
  });

  test("GET is not served", async () => {
    const s = setup();
    const token = s.issue("main");
    for (const method of ["GET", "DELETE"]) {
      const res = await s.handler(
        new Request("http://127.0.0.1/mcp", {
          method,
          headers: { authorization: `Bearer ${token}` },
        }),
      );
      expect(res.status).toBe(405);
      expect(res.headers.get("allow")).toBe("POST");
    }
  });

  test("bearer header variants", async () => {
    const s = setup();
    const t = s.issue("main");
    const table: [string, number][] = [
      [`bearer ${t}`, 200],
      [`Bearer  ${t}`, 200],
      [`Bearer ${t} extra`, 401],
      [`Basic ${t}`, 401],
      ["Bearer", 401],
    ];
    for (const [header, status] of table) {
      expect((await s.post({ authorization: header })).status).toBe(status);
    }
  });

  test("malformed JSON body with a valid token gives 400", async () => {
    const s = setup();
    const res = await s.post({ authorization: `Bearer ${s.issue("main")}` }, "{not json");
    expect(res.status).toBe(400);
    expect(s.audit.records).toEqual([]);
  });

  test("revoking between calls gives 401 on the next request", async () => {
    const s = setup();
    const token = s.issue("main");
    expect((await s.post({ authorization: `Bearer ${token}` })).status).toBe(200);
    s.tokens.revoke(binding("main").sessionId);
    expect((await s.post({ authorization: `Bearer ${token}` })).status).toBe(401);
  });
});

/** Text of the first content block of a tool result. */
function firstText(res: object): string {
  const content = "content" in res ? res.content : undefined;
  const first: unknown = Array.isArray(content) ? content[0] : undefined;
  if (!isRecord(first) || typeof first.text !== "string") throw new Error("no text content");
  return first.text;
}

describe("MCP endpoint", () => {
  test("Listing over MCP", async () => {
    const s = setup();
    const client = await s.connect(s.issue("shaping"));
    expect(client.getServerVersion()?.name).toBe("livespec");
    const { tools } = await client.listTools();
    const expected = s.registry.list("shaping");
    expect(tools.map((t) => t.name)).toEqual(expected.map((t) => t.name));
    expect(tools.map((t) => t.inputSchema)).toEqual(expected.map((t) => ({ ...t.inputSchema })));
  });

  test("Call over MCP", async () => {
    const s = setup();
    const client = await s.connect(s.issue("main"));
    const res = await client.callTool({ name: "echo_items", arguments: { query: "x" } });
    expect(res.isError).toBeFalsy();
    expect(JSON.parse(firstText(res))).toEqual([{ id: "c1" }]);
    const obj = await client.callTool({ name: "get_obj", arguments: {} });
    expect(obj.structuredContent).toEqual({ a: 1 });
  });

  test("failure outcomes become isError results", async () => {
    const s = setup();
    const client = await s.connect(s.issue("main"));
    const bad = await client.callTool({ name: "echo_items", arguments: { query: 1 } });
    expect(bad.isError).toBe(true);
    expect(firstText(bad)).toContain("invalid");
    const failed = await client.callTool({ name: "fails", arguments: {} });
    expect(failed.isError).toBe(true);
    expect(firstText(failed)).toBe("failed: not-found: nothing here");
  });

  test("Failed call with details over MCP", async () => {
    const s = setup();
    const client = await s.connect(s.issue("main"));
    const res = await client.callTool({ name: "incomplete", arguments: {} });
    expect(res.isError).toBe(true);
    expect(firstText(res)).toBe(
      'failed: phase-incomplete: the phase is incomplete\n{"issues":["a"]}',
    );
  });

  test("Failed call without details", async () => {
    const s = setup();
    const client = await s.connect(s.issue("main"));
    const res = await client.callTool({ name: "fails", arguments: {} });
    expect(firstText(res)).toBe("failed: not-found: nothing here");
  });

  test("Refused call over MCP", async () => {
    const s = setup();
    const client = await s.connect(s.issue("scout"));
    const res = await client.callTool({ name: "submit_finding", arguments: {} });
    expect(res.isError).toBe(true);
    expect(firstText(res)).toContain("unavailable");
  });
});
