import { afterEach, describe, expect, test } from "bun:test";
import { idOf, type SessionId } from "@livespec/contracts";
import { createBed, type Bed } from "../testing/index.ts";
import {
  CHANGE,
  enqueueOk,
  mainRequest,
  openIdle,
  openOk,
  scoutRequest,
  SHAPING,
  shapingRequest,
  stateOf,
  tokenOf,
  until,
  USAGE,
} from "../testing/support.ts";

let bed: Bed;
afterEach(async () => {
  await bed.pool.dispose();
  await bed.dispose();
});

/** The states published for `id`, in order, with the subject they name. */
const statesOf = (id: SessionId) =>
  bed.bus.published.flatMap((e) =>
    e.type === "session.state-changed" && e.payload.sessionId === id ? [e.payload] : [],
  );

describe("state events", () => {
  test("Turn start and end publish the state", async () => {
    bed = await createBed({ tier: "deep" });
    const id = await openIdle(bed, mainRequest());
    await enqueueOk(bed, id, "instruction", "go");
    await until(async () => (await stateOf(bed, id)) === "running");
    bed.port.finishTurn(id);
    await until(() => statesOf(id).length === 5);
    expect(statesOf(id)).toEqual(
      (["pending", "starting", "idle", "running", "idle"] as const).map((state) => ({
        sessionId: id,
        state,
        changeId: CHANGE,
      })),
    );
  });

  test("a failed and a closed session publish their state", async () => {
    bed = await createBed();
    const failed = await openIdle(bed, scoutRequest({ taskId: "a" }));
    const closed = await openIdle(bed, scoutRequest({ taskId: "b" }));
    bed.port.emit(failed, { kind: "exited", code: 1 });
    await until(() => statesOf(failed).at(-1)?.state === "failed");
    await bed.pool.close(closed);
    expect(statesOf(closed).at(-1)?.state).toBe("closed");
  });

  test("a Shaping session names its Shaping only", async () => {
    bed = await createBed({ tier: "deep", originSet: false });
    const id = await openOk(bed, shapingRequest());
    expect(statesOf(id)).toEqual([{ sessionId: id, state: "pending", shapingId: SHAPING }]);
    // The same generation again stores nothing, so it publishes nothing.
    await openOk(bed, shapingRequest());
    expect(statesOf(id)).toHaveLength(1);
  });
});

describe("updates", () => {
  test("Turn records usage", async () => {
    bed = await createBed({ tier: "deep" });
    const id = await openIdle(bed, mainRequest());
    await enqueueOk(bed, id, "instruction", "go");
    await until(async () => (await stateOf(bed, id)) === "running");
    bed.clock.advance(2000);
    bed.port.finishTurn(id, { input: 100, output: 10, cacheRead: 80, cacheWrite: 0 });
    await until(async () => (await bed.usage.list({})).length === 1);
    const [record] = await bed.usage.list({});
    expect(record).toMatchObject({
      sessionId: id,
      role: "main",
      modelId: "model-a",
      tier: "deep",
      durationMs: 2000,
      tokens: { input: 100, output: 10, cacheRead: 80, cacheWrite: 0 },
    });
    expect((await bed.repo.find(id))?.warmUntil).toEqual(
      new Date(bed.clock.now().getTime() + 30 * 60_000),
    );
  });

  test("Implementer usage names its unit", async () => {
    bed = await createBed({ tier: "broad" });
    const unitId = idOf("unit", "u-1");
    const id = await openIdle(
      bed,
      scoutRequest({
        role: "implementer",
        work: { kind: "implementer", difficulty: "medium", tags: [], files: [], fixRound: 1 },
        unitId,
      }),
    );
    await enqueueOk(bed, id, "instruction", "go");
    await until(async () => (await stateOf(bed, id)) === "running");
    bed.port.finishTurn(id, USAGE);
    await until(async () => (await bed.usage.list({})).length === 1);
    expect((await bed.usage.list({}))[0]?.unitId).toBe(unitId);
  });

  test("Agent exits", async () => {
    bed = await createBed();
    const id = await openIdle(bed, scoutRequest());
    const token = tokenOf(bed, id);
    expect(bed.tokens.resolve(token)?.sessionId).toBe(id);
    await enqueueOk(bed, id, "instruction", "go");
    await until(async () => (await stateOf(bed, id)) === "running");
    bed.port.emit(id, { kind: "exited", code: 1 });
    await until(async () => (await stateOf(bed, id)) === "failed");
    expect(
      bed.bus.published.some((e) => e.type === "session.ended" && e.payload.reason === "exited"),
    ).toBe(true);
    expect(bed.deps.pools.slots.held()).toHaveLength(0);
    expect(bed.tokens.resolve(token)).toBeUndefined();
    await bed.pool.dispose();
    expect(bed.scratch.calls.filter((c) => c.method === "remove")).toEqual([
      { method: "remove", id },
    ]);
  });

  test("Activity events are coalesced", async () => {
    bed = await createBed();
    const id = await openIdle(bed, scoutRequest());
    await enqueueOk(bed, id, "instruction", "go");
    await until(async () => (await stateOf(bed, id)) === "running");
    const before = bed.bus.published.filter((e) => e.type === "session.activity").length;
    for (let i = 0; i < 10; i++) bed.port.emit(id, { kind: "message", text: `m${i}` });
    await until(async () => (await bed.pool.activity(id, { after: 0, limit: 5 })).length > 0);
    await until(async () => (await bed.repo.find(id))?.activityVersion === 10);
    bed.timers.tick(250);
    await until(
      () => bed.bus.published.filter((e) => e.type === "session.activity").length - before <= 2,
    );
    const events = bed.bus.published.filter((e) => e.type === "session.activity");
    expect(events.length - before).toBeLessThanOrEqual(2);
    const last = events.at(-1);
    expect(last?.type === "session.activity" && last.payload.version).toBe(10);
  });

  test("Messages of one turn are one row", async () => {
    bed = await createBed();
    const id = await openIdle(bed, scoutRequest());
    await enqueueOk(bed, id, "instruction", "go");
    await until(async () => (await stateOf(bed, id)) === "running");
    bed.port.emit(id, { kind: "message", text: "a" });
    bed.port.emit(id, { kind: "message", text: "b" });
    await until(async () => (await bed.pool.activity(id, { after: 0, limit: 5 })).length === 1);
    await until(
      async () => (await bed.pool.activity(id, { after: 0, limit: 5 }))[0]?.text === "ab",
    );
  });
});
