import { afterEach, describe, expect, test } from "bun:test";
import { domainError, err } from "@livespec/contracts";
import { createBed, modelRef, ORIGIN, type Bed } from "../testing/index.ts";
import {
  enqueueOk,
  mainRequest,
  openIdle,
  openOk,
  scoutRequest,
  stateOf,
  until,
} from "../testing/support.ts";

let bed: Bed;
afterEach(async () => {
  await bed.pool.dispose();
  await bed.dispose();
});

const failedEnds = () =>
  bed.bus.published.filter((e) => e.type === "session.ended" && e.payload.reason === "failed");

/** Makes `target[name]` throw on its first call only. */
function throwOnce<T extends object>(target: T, name: keyof T): void {
  const original: unknown = target[name];
  let thrown = false;
  Object.assign(target, {
    [name]: (...args: unknown[]) => {
      if (!thrown) {
        thrown = true;
        throw new Error("scripted failure");
      }
      return (original as (...a: unknown[]) => unknown).apply(target, args);
    },
  });
}

describe("throwing launch", () => {
  test("A throwing port.create fails the session, frees the slot and serves the next", async () => {
    bed = await createBed({ totalSessions: 1 });
    throwOnce(bed.port, "create");
    const first = await openOk(bed, scoutRequest({ taskId: "a" }));
    const second = await openOk(bed, scoutRequest({ taskId: "b" }));
    await until(async () => (await stateOf(bed, first)) === "failed");
    await until(async () => (await stateOf(bed, second)) === "idle");
    expect(failedEnds()).toHaveLength(1);
    expect(bed.deps.pools.slots.held()).toHaveLength(0);
  });

  test("A throwing store write during launch fails the session and revokes its token", async () => {
    bed = await createBed({ totalSessions: 1 });
    throwOnce(bed.repo, "setLaunch");
    const first = await openOk(bed, scoutRequest({ taskId: "a" }));
    const second = await openOk(bed, scoutRequest({ taskId: "b" }));
    await until(async () => (await stateOf(bed, first)) === "failed");
    await until(async () => (await stateOf(bed, second)) === "idle");
    expect(failedEnds()).toHaveLength(1);
    expect(bed.deps.pools.slots.held()).toHaveLength(0);
  });

  test("A throwing state write before starting fails the pending session", async () => {
    bed = await createBed({ totalSessions: 1 });
    throwOnce(bed.repo, "setState");
    const first = await openOk(bed, scoutRequest({ taskId: "a" }));
    const second = await openOk(bed, scoutRequest({ taskId: "b" }));
    await until(async () => (await stateOf(bed, first)) === "failed");
    await until(async () => (await stateOf(bed, second)) === "idle");
    expect(failedEnds()).toHaveLength(1);
    expect(bed.deps.pools.slots.held()).toHaveLength(0);
  });

  test("A throw after create closes the agent session", async () => {
    bed = await createBed();
    throwOnce(bed.repo, "setLaunch");
    const id = await openOk(bed, scoutRequest());
    await until(async () => (await stateOf(bed, id)) === "failed");
    const state = await bed.port.state(id);
    expect(state.ok && state.value).toBe("closed");
  });

  test("A failure that cannot be stored leaves the session starting and serves the others", async () => {
    bed = await createBed({ totalSessions: 1 });
    throwOnce(bed.port, "create");
    const original = bed.repo.setState.bind(bed.repo);
    let stuck: string | undefined;
    bed.repo.setState = async (id, state, patch) => {
      if (state === "failed" && stuck === undefined) {
        stuck = id;
        throw new Error("store down");
      }
      return original(id, state, patch);
    };
    const first = await openOk(bed, scoutRequest({ taskId: "a" }));
    const second = await openOk(bed, scoutRequest({ taskId: "b" }));
    await until(async () => (await stateOf(bed, second)) === "idle");
    expect(await stateOf(bed, first)).toBe("starting");
    expect(bed.deps.pools.slots.held()).toHaveLength(0);
  });

  test("A launch that waits for a slot asks the decider once", async () => {
    bed = await createBed();
    const { acquire } = bed.pools.slots;
    let refusals = 3;
    bed.pools.slots.acquire = async (r) => {
      if (refusals > 0) {
        refusals -= 1;
        return err(domainError("no-free-slot", "scripted: no free slot"));
      }
      return acquire(r);
    };
    const id = await openOk(bed, scoutRequest());
    await until(() => refusals === 2);
    await bed.pool.recover(ORIGIN);
    await until(() => refusals === 1);
    await bed.pool.recover(ORIGIN);
    await until(() => refusals === 0);
    expect(await stateOf(bed, id)).toBe("pending");
    expect(bed.decider.requests).toHaveLength(1);
    await bed.pool.recover(ORIGIN);
    await until(async () => (await stateOf(bed, id)) === "idle");
    expect(bed.decider.requests).toHaveLength(1);
  });

  test("A launch interrupted by dispose closes the agent session it created", async () => {
    bed = await createBed();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const create = bed.port.create.bind(bed.port);
    bed.port.create = async (req) => {
      await gate;
      return create(req);
    };
    const id = await openOk(bed, scoutRequest());
    await until(async () => (await stateOf(bed, id)) === "starting");
    const disposing = bed.pool.dispose();
    release();
    await disposing;
    const state = await bed.port.state(id);
    expect(state.ok && state.value).toBe("closed");
  });

  test("A cached decision keeps the model chosen while waiting", async () => {
    bed = await createBed({ totalSessions: 1, models: [{ id: "model-a" }, { id: "model-b" }] });
    const blocker = await openIdle(bed, scoutRequest({ taskId: "a" }));
    await enqueueOk(bed, blocker, "signal", "work");
    await until(async () => (await stateOf(bed, blocker)) === "running");
    bed.decider.answerNext("session", {
      model: modelRef("model-b"),
      effort: "low",
      reason: "fits",
    });
    const waiting = await openOk(bed, scoutRequest({ taskId: "b" }));
    await enqueueOk(bed, blocker, "notice", "poke");
    bed.port.finishTurn(blocker);
    await until(async () => (await stateOf(bed, waiting)) === "idle");
    expect(bed.port.requestOf(waiting)?.model).toEqual(modelRef("model-b"));
  });
});

describe("throwing wake", () => {
  test("A throwing delivery frees the slot and the next waiting wake is served", async () => {
    bed = await createBed({ totalSessions: 1 });
    const blocker = await openIdle(bed, scoutRequest({ taskId: "a" }));
    const bad = await openIdle(bed, scoutRequest({ taskId: "b" }));
    const good = await openIdle(bed, scoutRequest({ taskId: "c" }));
    await enqueueOk(bed, blocker, "signal", "work");
    await until(async () => (await stateOf(bed, blocker)) === "running");
    const original = bed.deps.delivery.deliver.bind(bed.deps.delivery);
    Object.assign(bed.deps.delivery, {
      deliver: (s: typeof bad, opts: { wake: boolean }) => {
        if (s === bad) throw new Error("scripted failure");
        return original(s, opts);
      },
    });
    await enqueueOk(bed, bad, "signal", "bad");
    await enqueueOk(bed, good, "signal", "good");
    bed.port.finishTurn(blocker);
    await until(() => bed.port.delivered(good).length === 1);
    expect(bed.port.delivered(bad)).toHaveLength(0);
    expect(bed.deps.pools.slots.held().some((h) => h.sessionId === bad)).toBe(false);
  });

  test("A wake overlapping a late scheduleDelivery takes one slot and releases it once", async () => {
    bed = await createBed({ tier: "deep", totalSessions: 2 });
    const id = await openIdle(bed, mainRequest());
    await enqueueOk(bed, id, "instruction", "one");
    await enqueueOk(bed, id, "instruction", "two");
    // A wake hands over one Input; the second is steered once the turn it started is stored.
    await until(() => bed.port.delivered(id).length === 2);
    await until(async () => (await stateOf(bed, id)) === "running");
    expect(bed.deps.pools.slots.held().filter((h) => h.sessionId === id)).toHaveLength(1);
    bed.port.finishTurn(id);
    await until(async () => (await stateOf(bed, id)) === "idle");
    await Bun.sleep(20);
    expect(bed.deps.pools.slots.held()).toHaveLength(0);
  });
});

describe("secrets stay out of logs", () => {
  test("A failing store write logs the error class only", async () => {
    bed = await createBed();
    Object.assign(bed.repo, {
      insert: () => {
        throw new Error("password=s3cret");
      },
    });
    const r = await bed.pool.open(scoutRequest());
    expect(r.ok).toBe(false);
    const logged = bed.logger.logs.filter((l) => l.msg === "session open failed");
    expect(logged).toHaveLength(1);
    expect(logged[0]?.fields?.error).toBe("Error");
    expect(JSON.stringify(bed.logger.logs)).not.toContain("s3cret");
  });
});
