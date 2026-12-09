import { afterEach, describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import {
  buildLibrary,
  httpServer,
  p1,
  pi,
  planRequest,
  stdioServer,
  valueOf,
  type Built,
} from "./test-support.ts";

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0)) await c();
});
async function setup(values: Record<string, string> = {}): Promise<Built> {
  const b = await buildLibrary({ values });
  cleanups.push(() => b.dispose());
  return b;
}
const plan = async (b: Built, over: Parameters<typeof planRequest>[0] = {}) =>
  valueOf(await b.library.planSession(planRequest(over)));
const names = (p: { mcpServers: readonly { name: string }[] }) => p.mcpServers.map((s) => s.name);

describe("planSession", () => {
  test("Server not opted in is not passed", async () => {
    const b = await setup();
    await b.library.addServer(stdioServer("docs"));
    await b.library.addServer(stdioServer("sentry"));
    await b.library.optIn(p1, "docs");
    const p = await plan(b, { role: "main" });
    expect(names(p)).toEqual(["docs"]);
    expect(JSON.stringify([p.tools, p.excludeTools])).not.toContain("sentry");
  });

  test("Role and phase limits", async () => {
    const b = await setup();
    await b.library.addServer(stdioServer("docs"));
    await b.library.optIn(p1, "docs", { roles: ["implementer"], phaseKinds: ["build"] });
    const has = async (o: Parameters<typeof planRequest>[0]) =>
      names(await plan(b, o)).includes("docs");
    expect(await has({ role: "implementer", phaseKind: "build" })).toBe(true);
    expect(await has({ role: "implementer", phaseKind: "review" })).toBe(false);
    expect(await has({ role: "implementer" })).toBe(false);
    expect(await has({ role: "reviewer", phaseKind: "build" })).toBe(false);
  });

  test("Planned allowlist stays valid", async () => {
    const b = await setup();
    await b.library.reportRuntimeTools(pi, {
      servers: [
        { name: "a,b", tools: ["t"] },
        { name: "notes", tools: ["n,m", "ok"] },
      ],
      tools: ["x,y", "web_search"],
    });
    const p = await plan(b);
    expect(p.tools.length).toBeGreaterThan(0);
    expect(p.tools.some((t) => t.includes(","))).toBe(false);
    expect(p.excludeTools.some((t) => t.includes(","))).toBe(false);
  });

  test("Variables are resolved", async () => {
    const b = await setup({ DOCS_TOKEN: "abc" });
    await b.library.addServer(httpServer("sentry", ["DOCS_TOKEN"]));
    await b.library.optIn(p1, "sentry");
    const p = await plan(b);
    expect(p.mcpServers[0]).toEqual({
      transport: "http",
      name: "sentry",
      url: "https://docs.example.com/mcp",
      headers: { Authorization: "Bearer abc" },
    });
    expect(p.tools).toContain("mcp__sentry__*");
  });

  test("Value is substituted verbatim", async () => {
    const b = await setup({ T: "a$&b" });
    await b.library.addServer({
      name: "k",
      transport: { kind: "http", url: "https://x.example.com", headers: { "X-Key": "${T}-${T}" } },
      variables: ["T"],
    });
    await b.library.optIn(p1, "k");
    const p = await plan(b);
    expect(p.mcpServers[0]).toMatchObject({ headers: { "X-Key": "a$&b-a$&b" } });
  });

  test("Missing variable skips the server", async () => {
    const b = await setup();
    await b.library.addServer(stdioServer("docs", ["DOCS_TOKEN"]));
    await b.library.optIn(p1, "docs");
    const p = await plan(b);
    expect(p.mcpServers).toEqual([]);
    expect(p.skipped).toEqual([
      { name: "docs", reason: "missing-variable", variables: ["DOCS_TOKEN"] },
    ]);
  });

  test("Only passed servers resolve variables", async () => {
    const b = await setup({ DOCS_TOKEN: "x" });
    await b.library.addServer(stdioServer("docs", ["DOCS_TOKEN"]));
    await b.library.optIn(p1, "docs", { roles: ["implementer"] });
    await plan(b, { role: "reviewer" });
    expect(b.secrets.requested).toEqual([]);
    await b.library.deny(p1, { role: null, kind: "server", name: "docs" });
    await plan(b, { role: "implementer" });
    expect(b.secrets.requested).toEqual([]);
  });

  test("Denied name skips the project server", async () => {
    const b = await setup();
    await b.library.addServer(stdioServer("notes"));
    await b.library.optIn(p1, "notes");
    await b.library.deny(p1, { role: null, kind: "server", name: "notes" });
    const p = await plan(b);
    expect(p.mcpServers).toEqual([]);
    expect(p.skipped).toEqual([{ name: "notes", reason: "denied" }]);
    expect(p.excludeTools).toContain("mcp__notes__*");
  });

  test("Role-limited denial skips only that role", async () => {
    const b = await setup();
    await b.library.addServer(stdioServer("notes"));
    await b.library.optIn(p1, "notes");
    await b.library.deny(p1, { role: "reviewer", kind: "server", name: "notes" });
    expect(names(await plan(b, { role: "reviewer" }))).toEqual([]);
    expect(names(await plan(b, { role: "main" }))).toEqual(["notes"]);
  });

  test("Tool denial on a project server", async () => {
    const b = await setup();
    await b.library.addServer(stdioServer("docs"));
    await b.library.optIn(p1, "docs");
    await b.library.deny(p1, { role: null, kind: "tool", name: "mcp__docs__delete" });
    const p = await plan(b);
    expect(names(p)).toEqual(["docs"]);
    expect(p.tools).toContain("mcp__docs__*");
    expect(p.excludeTools).toEqual(["mcp__docs__delete"]);
  });

  test("Denied runtime tool is excluded from the allowlist", async () => {
    const b = await setup();
    await b.library.reportRuntimeTools(pi, { servers: [], tools: ["web_search", "codemode"] });
    await b.library.deny(p1, { role: "reviewer", kind: "tool", name: "web_search" });
    const baseTools = ["read", "web_search"];
    const r = await plan(b, { role: "reviewer", baseTools });
    expect([r.tools, r.excludeTools]).toEqual([["read", "codemode"], ["web_search"]]);
    const m = await plan(b, { role: "main", baseTools });
    expect([m.tools, m.excludeTools]).toEqual([["read", "web_search", "codemode"], []]);
  });

  test("Denied runtime server", async () => {
    const b = await setup();
    await b.library.reportRuntimeTools(pi, {
      servers: [
        { name: "github", tools: [] },
        { name: "notes", tools: [] },
      ],
      tools: [],
    });
    await b.library.deny(p1, { role: null, kind: "server", name: "github" });
    const p = await plan(b);
    expect(p.tools).toContain("mcp__notes__*");
    expect(p.tools).not.toContain("mcp__github__*");
    expect(p.excludeTools).toContain("mcp__github__*");
  });

  test("No runtime report", async () => {
    const b = await setup();
    await b.library.addServer(stdioServer("docs"));
    await b.library.optIn(p1, "docs");
    expect((await plan(b, { baseTools: ["read"] })).tools).toEqual(["read", "mcp__docs__*"]);
  });

  test("Denial without a runtime report", async () => {
    const b = await setup();
    await b.library.deny(p1, { role: null, kind: "server", name: "github" });
    await b.library.deny(p1, { role: null, kind: "tool", name: "web_search" });
    const p = await plan(b, { baseTools: ["read", "web_search"] });
    expect(p.tools).toEqual(["read"]);
    expect([...p.excludeTools].sort()).toEqual(["mcp__github__*", "web_search"]);
  });

  test("Flag is not a denial", async () => {
    const b = await setup();
    await b.library.reportRuntimeTools(pi, { servers: [{ name: "github", tools: [] }], tools: [] });
    const p = await plan(b);
    expect(p.tools).toContain("mcp__github__*");
    expect(p.excludeTools).toEqual([]);
  });

  test("Unknown project is refused", async () => {
    const b = await setup();
    const r = await b.library.planSession({ ...planRequest(), projectId: idOf("project", "zz") });
    expect(!r.ok && r.error.code).toBe("project-not-found");
  });

  test("A plan writes nothing", async () => {
    const b = await setup({ DOCS_TOKEN: "x" });
    await b.library.addServer(stdioServer("docs", ["DOCS_TOKEN"]));
    await b.library.optIn(p1, "docs");
    await b.library.deny(p1, { role: null, kind: "tool", name: "t" });
    await b.library.reportRuntimeTools(pi, { servers: [], tools: ["x"] });
    const count = async () => {
      const out: number[] = [];
      for (const t of [
        "mcp_servers",
        "project_mcp_servers",
        "runtime_tool_reports",
        "runtime_tool_denials",
      ] as const) {
        const r = await b.store.db
          .selectFrom(t)
          .select((e) => e.fn.countAll<number>().as("n"))
          .executeTakeFirstOrThrow();
        out.push(Number(r.n));
      }
      return out;
    };
    const before = await count();
    await plan(b);
    expect(await count()).toEqual(before);
  });
});
