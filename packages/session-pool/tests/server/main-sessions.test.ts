import { afterEach, describe, expect, test } from "bun:test";
import { idOf, ok } from "@livespec/contracts";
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

describe("poolMainSessions", () => {
  test("open opens the main session of the generation", async () => {
    bed = await createBed({ tier: "deep" });
    const opened = await adapter().open({ projectId: PROJECT, changeId: CHANGE, generation: 1 });
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    await until(async () => (await stateOf(bed, opened.value)) === "idle");
  });

  test("an unknown change is unavailable", async () => {
    bed = await createBed({ tier: "deep" });
    const opened = await adapter().open({
      projectId: PROJECT,
      changeId: idOf("change", "other"),
      generation: 1,
    });
    expect(!opened.ok && opened.error.code).toBe("unavailable");
  });

  test("replace, interrupt and close answer through the pool", async () => {
    bed = await createBed({ tier: "deep" });
    const main = adapter();
    const opened = await main.open({ projectId: PROJECT, changeId: CHANGE, generation: 1 });
    if (!opened.ok) throw new Error("open failed");
    await until(async () => (await stateOf(bed, opened.value)) === "idle");
    await enqueueOk(bed, opened.value, "notice", "unread");
    const replaced = await main.replace({ changeId: CHANGE, from: opened.value, generation: 2 });
    expect(replaced.ok).toBe(true);
    await until(async () => (await stateOf(bed, opened.value)) === "closed");
    if (!replaced.ok) return;
    expect((await main.interrupt(replaced.value)).ok).toBe(true);
    await main.close(replaced.value);
    await until(async () => (await stateOf(bed, replaced.value)) === "closed");
    const missing = await main.interrupt(idOf("session", "nope"));
    expect(!missing.ok && missing.error.code).toBe("unavailable");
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
