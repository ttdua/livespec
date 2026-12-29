import { afterEach, describe, expect, test } from "bun:test";
import { idOf, type SessionId } from "@livespec/contracts";
import type { Scope } from "@livespec/di";
import { sqliteSessionRepository } from "@livespec/session-pool/server";
import {
  parentSessionsOf,
  poolSubjectOf,
} from "../../../apps/web/src/lib/server/composition/scouts-adapters.ts";
import {
  EffectDispatcherToken,
  InputQueueToken,
  ScoutsToken,
  SessionPoolToken,
  ShapingsToken,
  StoreToken,
} from "../../../apps/web/src/lib/server/composition/tokens.ts";
import {
  createWorld,
  openShaping,
  ScriptedAcpSessions,
  seedProject,
  shapingSessionsOf,
  until,
  wireSessions,
  type SessionWorld,
} from "../support/sessions.ts";

let world: SessionWorld | undefined;
let app: Scope | undefined;
afterEach(async () => {
  await app?.dispose();
  app = undefined;
  await world?.dispose();
  world = undefined;
});

/** An active Shaping whose session dispatched a scout. Without an origin no session is launched. */
async function surveyed() {
  world = await createWorld();
  const wired = wireSessions(world, { agentSessions: new ScriptedAcpSessions() });
  app = wired;
  const { projectId } = await seedProject(world, wired);
  const shapingId = await openShaping(wired, projectId);
  await until(async () => (await shapingSessionsOf(wired, shapingId)).length === 1, "session");
  const dispatcher = (await shapingSessionsOf(wired, shapingId))[0]?.id;
  if (dispatcher === undefined) throw new Error("no Shaping session");
  const scout = idOf("session", "scout-1");
  const taskId = `shaping:${shapingId}:scout:1`;
  const opened = await wired.resolve(ScoutsToken).open({
    id: scout,
    taskId,
    projectId,
    subject: { kind: "shaping", shapingId },
    dispatcher,
    task: "find the callers of rateLimit",
  });
  if (!opened.ok) throw new Error(opened.error.code);
  const key = `scout-result:${scout}`;
  return {
    app: wired,
    shapingId,
    dispatcher,
    /** Submits the survey and runs the due effects. */
    deliver: async () => {
      const result = { summary: "three callers", openPoints: [] };
      const submitted = await wired.resolve(ScoutsToken).submit(taskId, result);
      if (!submitted.ok) throw new Error(submitted.error.code);
      await wired.resolve(EffectDispatcherToken).runDue();
    },
    replace: async (session: SessionId): Promise<SessionId> => {
      const replaced = await wired.resolve(SessionPoolToken).replace(session);
      if (!replaced.ok) throw new Error(replaced.error.code);
      return replaced.value.session;
    },
    resultsOf: async (sessionId: SessionId) =>
      (await wired.resolve(InputQueueToken).list({ sessionId }))
        .filter((i) => i.idempotencyKey === key)
        .map((i) => i.class),
    deliverEffect: () =>
      wired
        .resolve(StoreToken)
        .selectFrom("store_effects")
        .select("state")
        .where("idempotency_key", "=", key)
        .execute(),
  };
}

describe("Result delivery in the app", () => {
  test("Replaced parent receives the result", async () => {
    const s = await surveyed();
    const successor = await s.replace(s.dispatcher);
    expect(successor).not.toBe(s.dispatcher);
    await s.deliver();
    expect(await s.resultsOf(successor)).toEqual(["signal"]);
    expect(await s.resultsOf(s.dispatcher)).toEqual([]);
  });

  test.each([
    { name: "Failed parent keeps the result for its replacement", state: "failed" },
    { name: "Closed session of an open Shaping", state: "closed" },
  ] as const)("$name", async ({ state }) => {
    const s = await surveyed();
    await sqliteSessionRepository(s.app.resolve(StoreToken)).setState(s.dispatcher, state);
    await s.deliver();
    expect(await s.resultsOf(s.dispatcher)).toEqual(["signal"]);
    const successor = await s.replace(s.dispatcher);
    expect(successor).not.toBe(s.dispatcher);
    expect(await s.resultsOf(successor)).toEqual(["signal"]);
    expect(await s.resultsOf(s.dispatcher)).toEqual([]);
  });

  test("Closed subject gets no Input", async () => {
    const s = await surveyed();
    const declined = await s.app.resolve(ShapingsToken).decline(s.shapingId, "no", "user");
    expect(declined.ok).toBe(true);
    await s.deliver();
    expect(await s.resultsOf(s.dispatcher)).toEqual([]);
    expect(await s.deliverEffect()).toEqual([{ state: "done" }]);
  });
});

describe("Scout results in the app / parent sessions", () => {
  test("Unknown dispatcher has no holder", async () => {
    const parents = parentSessionsOf(
      () => ({ of: async () => undefined }),
      async () => true,
    );
    const subject = { kind: "shaping", shapingId: idOf("shaping", "sh1") } as const;
    expect(await parents.holderOf(idOf("session", "nope"), subject)).toBeUndefined();
  });

  test("Subjects map to the pool's", () => {
    const shapingId = idOf("shaping", "sh1");
    expect(poolSubjectOf({ kind: "shaping", shapingId })).toEqual({
      kind: "shaping",
      id: shapingId,
    });
    const changeId = idOf("change", "c1");
    expect(poolSubjectOf({ kind: "change", changeId })).toEqual({ kind: "change", id: changeId });
  });
});
