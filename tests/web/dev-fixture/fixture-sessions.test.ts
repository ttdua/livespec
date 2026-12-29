import { describe, expect, test } from "bun:test";
import { idOf, ok } from "@livespec/contracts";
import type { OpenSessionRequest } from "@livespec/session-pool/server";
import { createFixtureSessions } from "../../../apps/web/src/lib/features/dev-fixture/server/fixture-sessions.ts";

const P1 = idOf("project", "p1");
const P2 = idOf("project", "p2");
const C1 = idOf("change", "c1");

function setup() {
  const opened: OpenSessionRequest[] = [];
  const calls: string[] = [];
  const sessions = createFixtureSessions(async () => ({
    open: async (r) => {
      opened.push(r);
      return ok(idOf("session", `pool-${opened.length}`));
    },
    replace: async (from) => {
      calls.push(`replace ${from}`);
      return ok({ session: idOf("session", "pool-next"), replaced: true });
    },
    interrupt: async (id) => {
      calls.push(`interrupt ${id}`);
      return ok(undefined);
    },
    close: async (id) => {
      calls.push(`close ${id}`);
      return ok(undefined);
    },
  }));
  return { sessions, opened, calls };
}

describe("createFixtureSessions", () => {
  test("a project that is no timeline project keeps the fake ids", async () => {
    const { sessions, opened, calls } = setup();
    sessions.usePool(P1);
    const first = await sessions.open({ projectId: P2, changeId: C1, generation: 1 });
    expect(first).toEqual({ ok: true, value: idOf("session", "fixture-session-1") });
    const from = idOf("session", "fixture-session-1");
    expect(await sessions.replace({ changeId: C1, from, generation: 2 })).toEqual({
      ok: true,
      value: idOf("session", "fixture-session-2"),
    });
    await sessions.interrupt(from);
    await sessions.close(from);
    expect({ opened, calls }).toEqual({ opened: [], calls: [] });
  });

  test("a timeline project uses the pool, also for the session a replace opened", async () => {
    const { sessions, opened, calls } = setup();
    sessions.usePool(P1);
    const first = await sessions.open({ projectId: P1, changeId: C1, generation: 1 });
    expect(first).toEqual({ ok: true, value: idOf("session", "pool-1") });
    expect(opened[0]).toMatchObject({ role: "main", cwd: "/fixture/c1" });
    expect(opened[0]).not.toHaveProperty("generation");
    await sessions.replace({ changeId: C1, from: idOf("session", "pool-1"), generation: 2 });
    await sessions.interrupt(idOf("session", "pool-next"));
    await sessions.close(idOf("session", "pool-next"));
    expect(calls).toEqual(["replace pool-1", "interrupt pool-next", "close pool-next"]);
  });

  test("clear forgets the projects and the sessions", async () => {
    const { sessions, opened, calls } = setup();
    sessions.usePool(P1);
    await sessions.open({ projectId: P1, changeId: C1, generation: 1 });
    sessions.clear();
    await sessions.close(idOf("session", "pool-1"));
    await sessions.open({ projectId: P1, changeId: C1, generation: 1 });
    expect({ opened: opened.length, calls }).toEqual({ opened: 1, calls: [] });
  });
});
