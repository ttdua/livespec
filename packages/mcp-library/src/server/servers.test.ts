import { afterEach, describe, expect, test } from "bun:test";
import { isRecord } from "@livespec/contracts";
import { buildLibrary, p1, p2, stdioServer, type Built } from "./test-support.ts";

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0)) await c();
});
async function setup(): Promise<Built> {
  const b = await buildLibrary();
  cleanups.push(() => b.dispose());
  return b;
}
const fieldIn = (details: unknown): unknown => (isRecord(details) ? details.field : undefined);
const codeOf = (r: { ok: boolean; error?: { code: string; details?: unknown } }) =>
  r.ok ? "ok" : r.error?.code;
const fieldOf = (r: { ok: boolean; error?: { details?: unknown } }) =>
  r.ok ? null : fieldIn(r.error?.details);

describe("server lifecycle", () => {
  test("Valid stdio server", async () => {
    const { library } = await setup();
    const def = {
      name: "docs",
      transport: {
        kind: "stdio" as const,
        command: "/usr/local/bin/docs-mcp",
        args: ["--read-only"],
      },
      variables: ["DOCS_TOKEN"],
    };
    expect((await library.addServer(def)).ok).toBe(true);
    expect(await library.listServers()).toEqual([{ ...def, check: null, optIn: null }]);
  });

  test("Invalid names are refused", async () => {
    const { library } = await setup();
    for (const name of ["Docs", "-a", "a--b", "a-", "a".repeat(65)]) {
      const r = await library.addServer(stdioServer(name));
      expect([codeOf(r), fieldOf(r)]).toEqual(["invalid-server", "name"]);
    }
  });

  test("Invalid stdio and variable lists are refused", async () => {
    const { library } = await setup();
    const t = (command: string) => ({ kind: "stdio" as const, command, args: [] });
    const cases = [
      { name: "a", transport: t(""), variables: [] },
      { name: "a", transport: t("npx"), variables: [] },
      { name: "a", transport: t("/x"), variables: ["A", "A"] },
      {
        name: "a",
        transport: t("/x"),
        variables: Array.from({ length: 33 }, (_, i) => `V${i}`),
      },
    ];
    const got = [];
    for (const c of cases) {
      const r = await library.addServer(c);
      got.push([codeOf(r), fieldOf(r)]);
    }
    expect(got).toEqual([
      ["invalid-server", "command"],
      ["invalid-server", "command"],
      ["invalid-server", "variables"],
      ["invalid-server", "variables"],
    ]);
  });

  test("Reserved name is refused", async () => {
    const { library } = await setup();
    const r = await library.addServer(stdioServer("livespec"));
    expect([codeOf(r), fieldOf(r)]).toEqual(["invalid-server", "name"]);
    expect(await library.listServers()).toEqual([]);
  });

  test("Plain http to a remote host is refused", async () => {
    const { library } = await setup();
    const r = await library.addServer({
      name: "a",
      transport: { kind: "http", url: "http://mcp.example.com/mcp", headers: {} },
      variables: [],
    });
    expect([codeOf(r), fieldOf(r)]).toEqual(["invalid-server", "url"]);
  });

  test("Undeclared placeholder is refused", async () => {
    const { library } = await setup();
    const r = await library.addServer({
      name: "a",
      transport: {
        kind: "http",
        url: "https://x.example.com",
        headers: { Authorization: "Bearer ${B}" },
      },
      variables: ["A"],
    });
    expect([codeOf(r), fieldOf(r)]).toEqual(["invalid-server", "headers.Authorization"]);
  });

  test("Invalid variable name is refused", async () => {
    const { library } = await setup();
    const r = await library.addServer(stdioServer("a", ["docs-token"]));
    expect([codeOf(r), fieldOf(r)]).toEqual(["invalid-server", "variables"]);
  });

  test("Name taken", async () => {
    const { library } = await setup();
    await library.addServer(stdioServer("docs"));
    const other = { ...stdioServer("docs"), variables: ["X"] };
    expect(codeOf(await library.addServer(other))).toBe("name-taken");
    expect((await library.listServers())[0]?.variables).toEqual([]);
  });

  test("Update clears the check", async () => {
    const { library, probe } = await setup();
    await library.addServer(stdioServer("docs"));
    probe.script("docs", { ok: true, value: [{ name: "t", description: "d" }] });
    await library.checkServer("docs");
    expect((await library.listServers())[0]?.check?.outcome).toBe("ok");
    const next = {
      name: "docs",
      transport: { kind: "stdio" as const, command: "/usr/bin/docs", args: ["--new"] },
      variables: [],
    };
    expect((await library.updateServer(next)).ok).toBe(true);
    const [view] = await library.listServers();
    expect(view?.transport).toEqual(next.transport);
    expect(view?.check).toBeNull();
  });

  test("Update keeps opt-ins", async () => {
    const { library } = await setup();
    await library.addServer(stdioServer("docs"));
    await library.optIn(p1, "docs", { roles: ["main"] });
    await library.updateServer({
      ...stdioServer("docs"),
      transport: { kind: "stdio", command: "/x", args: ["a"] },
    });
    expect((await library.listServers(p1))[0]?.optIn).toEqual({
      roles: ["main"],
      phaseKinds: null,
    });
  });

  test("Update unknown server is refused", async () => {
    const { library } = await setup();
    expect(codeOf(await library.updateServer(stdioServer("nope")))).toBe("server-not-found");
    expect(await library.listServers()).toEqual([]);
  });

  test("Remove cascades opt-ins", async () => {
    const { library } = await setup();
    await library.addServer(stdioServer("docs"));
    await library.optIn(p1, "docs");
    await library.optIn(p2, "docs");
    const r = await library.removeServer("docs");
    expect(r.ok && r.value.optedIn).toEqual([p1, p2]);
    expect(await library.listServers(p1)).toEqual([]);
    await library.addServer(stdioServer("docs"));
    expect((await library.listServers(p1))[0]?.optIn).toBeNull();
    expect((await library.listServers(p2))[0]?.optIn).toBeNull();
  });

  test("Remove unknown server is refused", async () => {
    const { library } = await setup();
    expect(codeOf(await library.removeServer("nope"))).toBe("server-not-found");
  });
});
