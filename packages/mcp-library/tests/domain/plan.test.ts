import { describe, expect, test } from "bun:test";
import { buildPlan, type PlanInput } from "../../src/domain/plan.ts";
import type { Denial, ServerDefinition } from "../../src/domain/values.ts";

const none = { roles: null, phaseKinds: null };
const stdio = (name: string, variables: string[] = []): ServerDefinition => ({
  name,
  transport: { kind: "stdio", command: "/bin/x", args: [] },
  variables,
});
const httpDef = (name: string, header: string, variables: string[]): ServerDefinition => ({
  name,
  transport: { kind: "http", url: "https://h/m", headers: { "X-Key": header } },
  variables,
});
const base = (over: Partial<PlanInput> = {}): PlanInput => ({
  servers: [],
  values: new Map(),
  report: null,
  denials: [],
  role: "main",
  baseTools: [],
  ...over,
});
const deny = (kind: Denial["kind"], name: string, role: Denial["role"] = null): Denial => ({
  role,
  kind,
  name,
});

describe("buildPlan", () => {
  test("substitutes every placeholder", () => {
    const p = buildPlan(
      base({
        servers: [{ def: httpDef("w", "${T}-${T}", ["T"]), limits: none }],
        values: new Map([["T", "v"]]),
      }),
    );
    expect(p.mcpServers[0]).toMatchObject({ headers: { "X-Key": "v-v" } });
  });
  test("keeps replacement patterns verbatim", () => {
    const p = buildPlan(
      base({
        servers: [{ def: httpDef("w", "${T}-${T}", ["T"]), limits: none }],
        values: new Map([["T", "a$&b"]]),
      }),
    );
    expect(p.mcpServers[0]).toMatchObject({ headers: { "X-Key": "a$&b-a$&b" } });
  });
  test("stdio env holds only declared variables", () => {
    const p = buildPlan(
      base({
        servers: [{ def: stdio("d", ["A"]), limits: none }],
        values: new Map([
          ["A", "1"],
          ["B", "2"],
        ]),
      }),
    );
    expect(p.mcpServers[0]).toMatchObject({ transport: "stdio", env: { A: "1" } });
  });
  test("missing variable skips the server", () => {
    const p = buildPlan(base({ servers: [{ def: stdio("d", ["A"]), limits: none }] }));
    expect(p.mcpServers).toEqual([]);
    expect(p.skipped).toEqual([{ name: "d", reason: "missing-variable", variables: ["A"] }]);
  });
  test("server denial skips and excludes", () => {
    const p = buildPlan(
      base({
        servers: [{ def: stdio("notes"), limits: none }],
        denials: [deny("server", "notes")],
      }),
    );
    expect(p.skipped).toEqual([{ name: "notes", reason: "denied" }]);
    expect(p.excludeTools).toContain("mcp__notes__*");
    expect(p.tools).not.toContain("mcp__notes__*");
  });
  test("tool denial keeps the server", () => {
    const p = buildPlan(
      base({
        servers: [{ def: stdio("docs"), limits: none }],
        denials: [deny("tool", "mcp__docs__delete")],
      }),
    );
    expect(p.mcpServers.map((s) => s.name)).toEqual(["docs"]);
    expect(p.tools).toContain("mcp__docs__*");
    expect(p.excludeTools).toEqual(["mcp__docs__delete"]);
  });
  test("allowlist order and de-duplication", () => {
    const p = buildPlan(
      base({
        baseTools: ["read", "web_search"],
        servers: [{ def: stdio("docs"), limits: none }],
        report: {
          servers: [
            { name: "docs", tools: [] },
            { name: "github", tools: [] },
            { name: "notes", tools: [] },
          ],
          tools: ["web_search", "codemode", "other"],
        },
        denials: [deny("server", "github"), deny("tool", "web_search"), deny("tool", "other")],
      }),
    );
    expect(p.tools).toEqual(["read", "mcp__docs__*", "mcp__notes__*", "codemode"]);
    expect(p.excludeTools).toEqual(["web_search", "other", "mcp__github__*"]);
  });
  test("null report yields base and project servers only", () => {
    const p = buildPlan(
      base({ baseTools: ["read"], servers: [{ def: stdio("docs"), limits: none }] }),
    );
    expect(p.tools).toEqual(["read", "mcp__docs__*"]);
  });
  test("role-limited denial applies only to that role", () => {
    const d = [deny("tool", "web_search", "reviewer")];
    const input = { baseTools: ["read", "web_search"], denials: d };
    expect(buildPlan(base({ ...input, role: "reviewer" })).tools).toEqual(["read"]);
    expect(buildPlan(base({ ...input, role: "main" })).tools).toEqual(["read", "web_search"]);
    expect(buildPlan(base({ ...input, role: "main" })).excludeTools).toEqual([]);
  });
  test("limits gate admission", () => {
    const limits = { roles: ["implementer"], phaseKinds: null } as const;
    const s = [{ def: stdio("d", ["A"]), limits }];
    const values = new Map<string, string>();
    expect(buildPlan(base({ servers: s, values, role: "reviewer" })).skipped).toEqual([]);
  });
});

describe("buildPlan ordering", () => {
  test("passed servers and their allowlist entries are sorted by name", () => {
    const p = buildPlan(
      base({
        servers: [
          { def: stdio("b"), limits: none },
          { def: stdio("a"), limits: none },
        ],
      }),
    );
    expect(p.mcpServers.map((s) => s.name)).toEqual(["a", "b"]);
    expect(p.tools).toEqual(["mcp__a__*", "mcp__b__*"]);
  });
});
