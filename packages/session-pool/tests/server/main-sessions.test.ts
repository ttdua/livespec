import { afterEach, describe, expect, test } from "bun:test";
import { idOf, ok, type SessionId } from "@livespec/contracts";
import { createBed, PROJECT, type Bed } from "../testing/index.ts";
import { poolMainSessions } from "../../src/server/main-sessions.ts";
import {
  CHANGE,
  enqueueOk,
  mainRequest,
  openIdle,
  openOk,
  replaceOk,
  scoutRequest,
  stateOf,
  texts,
  until,
} from "../testing/support.ts";

let bed: Bed;
afterEach(async () => {
  await bed.pool.dispose();
  await bed.dispose();
});

const adapter = () =>
  poolMainSessions(bed.pool, async (r) => (r.changeId === CHANGE ? mainRequest() : undefined));

const ask = { projectId: PROJECT, changeId: CHANGE };

const sessionsOf = async () => bed.pool.listSessions({ changeId: CHANGE });

/** A main session that is open and idle on the scripted agent. */
async function opened(main: ReturnType<typeof adapter>): Promise<SessionId> {
  const answer = await main.open(ask);
  if (!answer.ok) throw new Error(answer.error.code);
  await until(async () => (await stateOf(bed, answer.value)) === "idle");
  return answer.value;
}

async function replacedBy(
  answer: ReturnType<ReturnType<typeof adapter>["replace"]>,
): Promise<{ session: SessionId; replaced: boolean }> {
  const value = await answer;
  if (!value.ok) throw new Error(value.error.code);
  return value.value;
}

describe("Main sessions for changes", () => {
  test("open opens the main session once", async () => {
    bed = await createBed({ tier: "deep" });
    const main = adapter();
    const first = await opened(main);
    expect(await main.open(ask)).toEqual(ok(first));
    expect(await main.current(CHANGE)).toBe(first);
    expect(await sessionsOf()).toHaveLength(1);
  });

  test("an unknown change is unavailable", async () => {
    bed = await createBed({ tier: "deep" });
    const changeId = idOf("change", "other");
    const answer = await adapter().open({ projectId: PROJECT, changeId });
    expect(!answer.ok && answer.error.code).toBe("unavailable");
    expect(await adapter().current(changeId)).toBeUndefined();
    const interrupted = await adapter().interrupt(changeId);
    expect(!interrupted.ok && interrupted.error.code).toBe("unavailable");
  });

  test("open replaces a session that has ended", async () => {
    bed = await createBed({ tier: "deep" });
    const main = adapter();
    const first = await opened(main);
    await bed.pool.close(first);
    const next = await main.open(ask);
    expect(next.ok && next.value).not.toBe(first);
    expect(await main.current(CHANGE)).toBe(next.ok ? next.value : undefined);
  });

  test("replace takes over and replaceEnded keeps a live session", async () => {
    bed = await createBed({ tier: "deep" });
    const main = adapter();
    const first = await opened(main);
    await enqueueOk(bed, first, "notice", "unread");
    const next = await replacedBy(main.replace(CHANGE));
    expect(next.replaced).toBe(true);
    await until(async () => (await stateOf(bed, first)) === "closed");
    expect(await replacedBy(main.replaceEnded(CHANGE))).toEqual({ ...next, replaced: false });
  });

  test("replaceEnded opens the session of a change without one", async () => {
    bed = await createBed({ tier: "deep" });
    const answer = await replacedBy(adapter().replaceEnded(CHANGE));
    expect(answer.replaced).toBe(false);
    expect((await sessionsOf()).map((s) => s.id)).toEqual([answer.session]);
  });

  test("App start meets New session", async () => {
    bed = await createBed({ tier: "deep" });
    const main = adapter();
    const first = await opened(main);
    await bed.pool.close(first);
    const [user, start] = await Promise.all([
      replacedBy(main.replace(CHANGE)),
      replacedBy(main.replaceEnded(CHANGE)),
    ]);
    expect(start).toEqual({ session: user.session, replaced: false });
    expect(await sessionsOf()).toHaveLength(2);
  });

  test("a replace never joins a replaceEnded", async () => {
    bed = await createBed({ tier: "deep" });
    const main = adapter();
    const first = await opened(main);
    await bed.pool.close(first);
    await bed.repo.setHold(first, 1);
    const [start, user] = await Promise.all([
      replacedBy(main.replaceEnded(CHANGE)),
      replacedBy(main.replace(CHANGE)),
    ]);
    expect(user.replaced).toBe(true);
    expect(user.session).not.toBe(start.session);
    expect((await bed.repo.find(start.session))?.holdAfter).toBe(1);
    expect((await bed.repo.find(user.session))?.holdAfter).toBeNull();
    expect(await sessionsOf()).toHaveLength(3);
  });

  test("Two replacements of a change at once", async () => {
    bed = await createBed({ tier: "deep" });
    const main = adapter();
    await opened(main);
    const [one, two] = await Promise.all([
      replacedBy(main.replace(CHANGE)),
      replacedBy(main.replace(CHANGE)),
    ]);
    expect(two).toEqual({ session: one.session, replaced: false });
    expect(one.replaced).toBe(true);
    expect(await sessionsOf()).toHaveLength(2);
  });

  test("Interrupt reaches the successor", async () => {
    bed = await createBed({ tier: "deep" });
    const main = adapter();
    await opened(main);
    const { session } = await replacedBy(main.replace(CHANGE));
    await until(async () => (await stateOf(bed, session)) === "running");
    const ends: string[] = [];
    bed.port.subscribe(session, (u) => {
      if (u.kind === "turn-ended") ends.push(u.reason);
    });
    expect((await main.interrupt(CHANGE)).ok).toBe(true);
    await until(async () => (await stateOf(bed, session)) === "idle");
    expect(ends).toEqual(["interrupted"]);
  });

  test("close stops every main session that has not ended", async () => {
    bed = await createBed({ tier: "deep" });
    const main = adapter();
    const first = await opened(main);
    const rec = await bed.repo.find(first);
    // A replacement cut after its insert leaves two sessions that have not ended.
    const { session } = await bed.repo.insert({
      ...rec!,
      id: idOf("session", "s-next"),
      generation: 2,
      holdAfter: null,
    });
    await main.close(CHANGE);
    expect([await stateOf(bed, first), await stateOf(bed, session.id)]).toEqual([
      "closed",
      "closed",
    ]);
  });
});

describe("replacing a main session", () => {
  test("Two replacements at once", async () => {
    bed = await createBed({ tier: "deep" });
    const first = await openIdle(bed, mainRequest());
    const answers = await Promise.all([bed.pool.replace(first), bed.pool.replace(first)]);
    const values = answers.flatMap((a) => (a.ok ? [a.value] : []));
    expect(values.map((v) => v.replaced)).toEqual([true, false]);
    expect(values[0]?.session).toBe(values[1]!.session);
    const listed = await bed.pool.listSessions({ changeId: CHANGE });
    expect(listed.map((s) => s.generation)).toEqual([1, 2]);
  });

  test("two replacements of a subagent at once store one session", async () => {
    bed = await createBed();
    const first = await openIdle(bed, scoutRequest());
    const answers = await Promise.all([bed.pool.replace(first), bed.pool.replace(first)]);
    const values = answers.flatMap((a) => (a.ok ? [a.value] : []));
    expect(values.map((v) => v.replaced)).toEqual([true, false]);
    expect(values[0]?.session).toBe(values[1]!.session);
    expect(await bed.pool.listSessions({ changeId: CHANGE })).toHaveLength(2);
  });

  test("Replacing a hung main session", async () => {
    bed = await createBed({ tier: "deep" });
    const first = await openIdle(bed, mainRequest());
    await enqueueOk(bed, first, "instruction", "go");
    await until(async () => (await stateOf(bed, first)) === "running");
    const release = bed.port.holdDeliveries();
    const asked = Promise.withResolvers<void>();
    const deliver = bed.port.deliver.bind(bed.port);
    bed.port.deliver = (s, input) => {
      asked.resolve();
      return deliver(s, input);
    };
    const sending = enqueueOk(bed, first, "instruction", "queued");
    await asked.promise;
    const before = bed.timers.pending();
    const replacing = bed.pool.replace(first);
    await until(() => bed.timers.pending() > before);
    bed.timers.tick(10_000);
    const replaced = await replacing;
    if (!replaced.ok) throw new Error(replaced.error.code);
    const next = replaced.value.session;
    expect(await stateOf(bed, first)).toBe("closed");
    const held = await bed.queue.list({ sessionId: next });
    expect(held.map((i) => i.text)).toContain("queued");
    release();
    await sending;
    await until(() => texts(bed, next).includes("queued"));
  });

  test("a handoff that cannot be queued answers unavailable, and a retry completes it", async () => {
    bed = await createBed({ tier: "deep" });
    const first = await openIdle(bed, mainRequest());
    const enqueue = bed.queue.enqueue;
    bed.queue.enqueue = async () => {
      throw new TypeError("secret text");
    };
    const failed = await bed.pool.replace(first);
    expect(!failed.ok && failed.error.code).toBe("unavailable");
    expect(bed.logger.logs).toContainEqual({
      level: "warn",
      msg: "session replacement failed",
      fields: { sessionId: first, error: "TypeError" },
    });
    const next = (await bed.pool.listSessions({ changeId: CHANGE })).at(-1)!.id;
    expect(next).not.toBe(first);
    await until(async () => (await stateOf(bed, next)) === "idle");

    bed.queue.enqueue = enqueue;
    for (const _ of ["retry", "once more"]) {
      const retried = await bed.pool.replace(first);
      expect(retried).toEqual(ok({ session: next, replaced: false }));
    }
    const held = await bed.queue.list({ sessionId: next });
    expect(held.map((i) => i.idempotencyKey)).toEqual([`session:${next}:handoff`]);
    expect(held[0]?.text).toContain(first);
    await until(() => texts(bed, next).length === 1);
  });

  test("replacing again launches a successor that is still pending", async () => {
    bed = await createBed({ tier: "deep" });
    const first = await openIdle(bed, mainRequest());
    const rec = await bed.repo.find(first);
    // A replacement cut after its insert: nothing asked for the launch.
    const { session } = await bed.repo.insert({
      ...rec!,
      id: idOf("session", "s-next"),
      generation: 2,
      holdAfter: null,
    });
    const retried = await bed.pool.replace(first);
    expect(retried).toEqual(ok({ session: session.id, replaced: false }));
    await until(() => texts(bed, session.id).some((t) => t.includes("which was replaced")));
    expect(await stateOf(bed, first)).toBe("closed");
  });

  test("replacing again with a hung holder does not hold up other launches", async () => {
    bed = await createBed({
      models: [
        { id: "model-a", tier: "deep" },
        { id: "model-b", tier: "basic" },
      ],
    });
    const first = await openIdle(bed, mainRequest());
    const next = await replaceOk(bed, first);
    await until(() => texts(bed, next).length === 1);
    const release = bed.port.holdDeliveries();
    try {
      const asked = Promise.withResolvers<void>();
      const deliver = bed.port.deliver.bind(bed.port);
      bed.port.deliver = (s, input) => {
        asked.resolve();
        return deliver(s, input);
      };
      const sending = enqueueOk(bed, next, "instruction", "hangs");
      await asked.promise;
      expect(await bed.pool.replace(first)).toEqual(ok({ session: next, replaced: false }));
      const scout = await openOk(bed, scoutRequest());
      await until(async () => (await stateOf(bed, scout)) === "idle");
      release();
      await sending;
    } finally {
      release();
    }
  });

  test("a superseded session whose holder has ended gets no handoff", async () => {
    bed = await createBed({ tier: "deep", originSet: false });
    const first = await openOk(bed, mainRequest());
    const next = await replaceOk(bed, first);
    await bed.pool.close(next);
    const before = await bed.queue.list({ sessionId: next });
    expect(await bed.pool.replace(first)).toEqual(ok({ session: next, replaced: false }));
    expect(await bed.queue.list({ sessionId: next })).toEqual(before);
    expect(await stateOf(bed, next)).toBe("closed");
  });

  test("an unknown session cannot be replaced", async () => {
    bed = await createBed({ tier: "deep" });
    const missing = await bed.pool.replace(idOf("session", "nope"));
    expect(!missing.ok && missing.error.code).toBe("session-not-found");
  });
});
