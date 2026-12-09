import { afterEach, describe, expect, test } from "bun:test";
import { ok } from "@livespec/contracts";
import { buildLibrary, p1, pi, stdioServer } from "./test-support.ts";

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0)) await c();
});

describe("persistence", () => {
  test("State survives a rebuild", async () => {
    const first = await buildLibrary();
    cleanups.push(() => first.dispose());
    await first.library.addServer(stdioServer("docs"));
    first.probe.script("docs", ok([{ name: "t", description: "d" }]));
    await first.library.checkServer("docs");
    await first.library.optIn(p1, "docs", { roles: ["main"] });
    await first.library.reportRuntimeTools(pi, {
      servers: [{ name: "notes", tools: ["a"] }],
      tools: ["x"],
    });
    await first.library.deny(p1, { role: null, kind: "tool", name: "old" });
    const before = [
      await first.library.listServers(p1),
      await first.library.runtimeTools({ projectId: p1, agentId: pi }),
    ];
    const second = await buildLibrary({ store: first.store });
    const after = [
      await second.library.listServers(p1),
      await second.library.runtimeTools({ projectId: p1, agentId: pi }),
    ];
    expect(after).toEqual(before);
    expect(before[0]).toHaveLength(1);
  });
});
