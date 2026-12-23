import { afterEach, describe, expect, test } from "bun:test";
import type { KyselyPlugin } from "kysely";
import { buildLibrary, p1, pi, stdioServer, type Built } from "./test-support.ts";

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0)) await c();
});

describe("list reads", () => {
  test("One read with opt-ins", async () => {
    const base = await buildLibrary();
    cleanups.push(() => base.dispose());
    let n = 0;
    const counter: KyselyPlugin = {
      transformQuery: (a) => {
        n += 1;
        return a.node;
      },
      transformResult: async (a) => a.result,
    };
    const { library } = await buildLibrary({
      store: base.store,
      db: base.store.db.withPlugin(counter),
    });
    for (const name of ["a", "b", "c"]) await library.addServer(stdioServer(name));
    await library.optIn(p1, "b", { roles: ["main"] });
    n = 0;
    const list = await library.listServers(p1);
    expect(list.map((s) => [s.name, s.optIn])).toEqual([
      ["a", null],
      ["b", { roles: ["main"], phaseKinds: null }],
      ["c", null],
    ]);
    expect(n).toBeLessThanOrEqual(2);
  });

  test("listServers without a project has no opt-ins", async () => {
    const b: Built = await buildLibrary();
    cleanups.push(() => b.dispose());
    await b.library.addServer(stdioServer("a"));
    await b.library.optIn(p1, "a");
    expect((await b.library.listServers()).map((s) => s.optIn)).toEqual([null]);
  });

  test("Forge names are flagged", async () => {
    const b = await buildLibrary();
    cleanups.push(() => b.dispose());
    await b.library.reportRuntimeTools(pi, {
      servers: ["github", "GitLab-MCP", "mcp_git", "digital", "notes"].map((name) => ({
        name,
        tools: [],
      })),
      tools: [],
    });
    const v = await b.library.runtimeTools({ projectId: p1, agentId: pi });
    expect(v.servers.map((s) => [s.name, s.flagged])).toEqual([
      ["github", true],
      ["GitLab-MCP", true],
      ["mcp_git", true],
      ["digital", false],
      ["notes", false],
    ]);
  });

  test("Inventory with denials", async () => {
    const b = await buildLibrary();
    cleanups.push(() => b.dispose());
    await b.library.reportRuntimeTools(pi, {
      servers: [{ name: "github", tools: [] }],
      tools: ["web_search"],
    });
    await b.library.deny(p1, { role: "reviewer", kind: "tool", name: "web_search" });
    await b.library.deny(p1, { role: "verifier", kind: "tool", name: "web_search" });
    await b.library.deny(p1, { role: null, kind: "tool", name: "old_tool" });
    const v = await b.library.runtimeTools({ projectId: p1, agentId: pi });
    expect(v.servers).toEqual([{ name: "github", tools: [], flagged: true, deniedFor: null }]);
    expect(v.tools).toEqual([{ name: "web_search", deniedFor: ["reviewer", "verifier"] }]);
    expect(v.unmatched).toEqual([{ role: null, kind: "tool", name: "old_tool" }]);
  });
});
