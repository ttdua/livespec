import { afterEach, describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { buildLibrary, codex, recordingLogger, p1, pi, type Built } from "./test-support.ts";

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0)) await c();
});
async function setup(): Promise<Built> {
  const b = await buildLibrary();
  cleanups.push(() => b.dispose());
  return b;
}
const view = (b: Built, agentId = pi) => b.library.runtimeTools({ projectId: p1, agentId });

describe("runtime inventory and denials", () => {
  test("Report replaces the previous one", async () => {
    const b = await setup();
    await b.library.reportRuntimeTools(pi, {
      servers: [
        { name: "github", tools: ["a"] },
        { name: "notes", tools: ["b"] },
      ],
      tools: [],
    });
    await b.library.reportRuntimeTools(codex, { servers: [{ name: "x", tools: [] }], tools: [] });
    b.clock.advance(1000);
    await b.library.reportRuntimeTools(pi, {
      servers: [{ name: "notes", tools: ["b"] }],
      tools: [],
    });
    const v = await view(b);
    expect(v.servers.map((s) => s.name)).toEqual(["notes"]);
    expect(v.reportedAt).toBe("2026-12-15T10:00:01.000Z");
    expect((await view(b, codex)).servers.map((s) => s.name)).toEqual(["x"]);
  });

  test("Invalid names are dropped", async () => {
    const logger = recordingLogger();
    const b = await buildLibrary({ logger });
    cleanups.push(() => b.dispose());
    await b.library.reportRuntimeTools(pi, {
      servers: [
        { name: "notes", tools: ["web_search", "*"] },
        { name: "bad,name", tools: [] },
      ],
      tools: ["-x"],
    });
    const v = await view(b);
    expect(v.servers.map((s) => s.name)).toEqual(["notes"]);
    expect(v.servers[0]?.tools).toEqual(["web_search"]);
    expect(v.tools).toEqual([]);
    const warns = logger.logs.filter((l) => l.level === "warn");
    expect(warns.map((w) => w.fields)).toEqual([
      { agent: "pi", name: "bad,name" },
      { agent: "pi", name: "*" },
      { agent: "pi", name: "-x" },
    ]);
  });

  test("Denial survives a new report", async () => {
    const b = await setup();
    await b.library.deny(p1, { role: null, kind: "server", name: "github" });
    await b.library.reportRuntimeTools(pi, { servers: [{ name: "github", tools: [] }], tools: [] });
    const v = await view(b);
    expect(v.servers[0]?.deniedFor).toBe("all");
    expect(v.unmatched).toEqual([]);
  });

  test("Pattern is refused", async () => {
    const b = await setup();
    const r = await b.library.deny(p1, { role: null, kind: "tool", name: "mcp__github__*" });
    expect(!r.ok && r.error.code).toBe("invalid-setting");
  });

  test("Unknown project is refused", async () => {
    const b = await setup();
    const r = await b.library.deny(idOf("project", "zz"), { role: null, kind: "tool", name: "x" });
    expect(!r.ok && r.error.code).toBe("project-not-found");
    const a = await b.library.allow(idOf("project", "zz"), { role: null, kind: "tool", name: "x" });
    expect(!a.ok && a.error.code).toBe("project-not-found");
  });

  test("Deny twice keeps one entry, allow removes it", async () => {
    const b = await setup();
    const d = { role: "reviewer", kind: "tool", name: "old" } as const;
    await b.library.deny(p1, d);
    await b.library.deny(p1, d);
    expect((await view(b)).unmatched).toEqual([d]);
    await b.library.allow(p1, d);
    expect((await view(b)).unmatched).toEqual([]);
  });
});
