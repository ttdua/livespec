import { describe, expect, test } from "bun:test";
import { idOf, ok } from "@livespec/contracts";
import type { OpenSessionRequest, SessionView } from "@livespec/session-pool/server";
import { createFixtureSessions } from "../../../apps/web/src/lib/features/dev-fixture/server/fixture-sessions.ts";

import { poolSession } from "../timelines/service-support.ts";

const P1 = idOf("project", "p1");
const P2 = idOf("project", "p2");
const C1 = idOf("change", "c1");

function setup() {
  const opened: OpenSessionRequest[] = [];
  const calls: string[] = [];
  const views: SessionView[] = [];
  const add = (session: string) => {
    const id = idOf("session", session);
    views.push(poolSession(id, { state: "idle" }));
    return id;
  };
  const sessions = createFixtureSessions(async () => ({
    open: async (r) => {
      opened.push(r);
      return ok(add(`pool-${opened.length}`));
    },
    replace: async (from) => {
      calls.push(`replace ${from}`);
      return ok({ session: add("pool-next"), replaced: true });
    },
    interrupt: async (id) => {
      calls.push(`interrupt ${id}`);
      return ok(undefined);
    },
    close: async (id) => {
      calls.push(`close ${id}`);
      return ok(undefined);
    },
    listSessions: async () => views,
  }));
  return { sessions, opened, calls };
}

describe("createFixtureSessions", () => {
  test("a project that is no timeline project keeps the fake ids", async () => {
    const { sessions, opened, calls } = setup();
    sessions.usePool(P1);
    const first = await sessions.open({ projectId: P2, changeId: C1 });
    expect(first).toEqual({ ok: true, value: idOf("session", "fixture-session-1") });
    expect(await sessions.replace(C1)).toEqual({
      ok: true,
      value: { session: idOf("session", "fixture-session-2"), replaced: true },
    });
    expect(await sessions.current(C1)).toBe(idOf("session", "fixture-session-2"));
    await sessions.interrupt(C1);
    await sessions.close(C1);
    expect({ opened, calls }).toEqual({ opened: [], calls: [] });
  });

  test("a timeline project uses the pool, also for the session a replace opened", async () => {
    const { sessions, opened, calls } = setup();
    sessions.usePool(P1);
    const first = await sessions.open({ projectId: P1, changeId: C1 });
    expect(first).toEqual({ ok: true, value: idOf("session", "pool-1") });
    expect(opened[0]).toMatchObject({ role: "main", cwd: "/fixture/c1" });
    await sessions.replace(C1);
    expect(await sessions.current(C1)).toBe(idOf("session", "pool-next"));
    await sessions.interrupt(C1);
    await sessions.close(C1);
    expect(calls).toEqual([
      "replace pool-1",
      "interrupt pool-next",
      "close pool-1",
      "close pool-next",
    ]);
  });

  test("clear forgets the projects and the sessions", async () => {
    const { sessions, opened, calls } = setup();
    sessions.usePool(P1);
    await sessions.open({ projectId: P1, changeId: C1 });
    sessions.clear();
    await sessions.close(C1);
    await sessions.open({ projectId: P1, changeId: C1 });
    expect({ opened: opened.length, calls }).toEqual({ opened: 1, calls: [] });
  });

  test("open and replaceEnded answer the change's session while it has not ended", async () => {
    const { sessions } = setup();
    sessions.usePool(P1);
    const first = idOf("session", "pool-1");
    await sessions.open({ projectId: P1, changeId: C1 });
    expect(await sessions.open({ projectId: P1, changeId: C1 })).toEqual(ok(first));
    expect(await sessions.replaceEnded(C1)).toEqual(ok({ session: first, replaced: false }));
  });
});
