import { afterEach, describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { buildLibrary, p1, stdioServer, type Built } from "./test-support.ts";

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0)) await c();
});
async function setup(): Promise<Built> {
  const b = await buildLibrary();
  cleanups.push(() => b.dispose());
  await b.library.addServer(stdioServer("docs"));
  return b;
}
const codeOf = (r: { ok: boolean; error?: { code: string } }) => (r.ok ? "ok" : r.error?.code);

describe("opt-ins", () => {
  test("Default is off", async () => {
    const { library } = await setup();
    expect((await library.listServers(p1))[0]?.optIn).toBeNull();
  });

  test("Opt-in with limits and replace", async () => {
    const { library } = await setup();
    const r = await library.optIn(p1, "docs", { roles: ["main"], phaseKinds: ["build"] });
    expect(r.ok && r.value).toEqual({ roles: ["main"], phaseKinds: ["build"] });
    await library.optIn(p1, "docs", { roles: ["reviewer"] });
    expect((await library.listServers(p1))[0]?.optIn).toEqual({
      roles: ["reviewer"],
      phaseKinds: null,
    });
  });

  test("Unknown project is refused", async () => {
    const { library } = await setup();
    expect(codeOf(await library.optIn(idOf("project", "zz"), "docs"))).toBe("project-not-found");
    expect(codeOf(await library.optOut(idOf("project", "zz"), "docs"))).toBe("project-not-found");
  });

  test("Unknown server is refused", async () => {
    const { library } = await setup();
    expect(codeOf(await library.optIn(p1, "nope"))).toBe("server-not-found");
    expect(codeOf(await library.optOut(p1, "nope"))).toBe("server-not-found");
  });

  test("Empty role limit is refused", async () => {
    const { library } = await setup();
    expect(codeOf(await library.optIn(p1, "docs", { roles: [] }))).toBe("invalid-setting");
    expect((await library.listServers(p1))[0]?.optIn).toBeNull();
  });

  test("Unknown phase kind is refused", async () => {
    const { library } = await setup();
    // @ts-expect-error deliberately not a phase kind
    const r = await library.optIn(p1, "docs", { phaseKinds: ["nope"] });
    expect(codeOf(r)).toBe("invalid-setting");
  });

  test("Opt-out", async () => {
    const { library } = await setup();
    await library.optIn(p1, "docs");
    expect((await library.optOut(p1, "docs")).ok).toBe(true);
    expect((await library.listServers(p1))[0]?.optIn).toBeNull();
  });
});
