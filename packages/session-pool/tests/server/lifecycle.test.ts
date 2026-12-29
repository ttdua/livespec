import type { SessionId } from "@livespec/contracts";
import { afterEach, describe, expect, test } from "bun:test";
import { createBed, type Bed } from "../testing/index.ts";
import {
  endedReasons,
  implementerRequest,
  enqueueOk,
  mainRequest,
  openIdle,
  openOk,
  scoutRequest,
  settled,
  stateOf,
  tokenOf,
  until,
} from "../testing/support.ts";

let bed: Bed;
afterEach(async () => {
  await bed.pool.dispose();
  await bed.dispose();
});

const running = async (id: Parameters<typeof stateOf>[1]) => {
  await enqueueOk(bed, id, "instruction", "go");
  await until(async () => (await stateOf(bed, id)) === "running");
};

const removals = () => bed.scratch.calls.filter((c) => c.method === "remove");

describe("scratch removal", () => {
  test("Removed at the end of a stopped session", async () => {
    bed = await createBed();
    const id = await openIdle(bed, scoutRequest());
    expect(removals()).toEqual([]);
    await bed.pool.close(id);
    await bed.pool.dispose();
    expect(removals()).toEqual([{ method: "remove", id }]);
  });

  test("Removed after the ended state is stored", async () => {
    bed = await createBed();
    const id = await openIdle(bed, scoutRequest());
    const setState = bed.repo.setState.bind(bed.repo);
    let removalsAtStore: number | undefined;
    bed.repo.setState = async (s, state, patch) => {
      await setState(s, state, patch);
      if (state === "closed") removalsAtStore = removals().length;
    };
    await bed.pool.close(id);
    expect(removalsAtStore).toBe(0);
    expect(removals()).toHaveLength(1);
  });

  test("Stopping does not wait for the removal, disposing does", async () => {
    bed = await createBed();
    const id = await openIdle(bed, scoutRequest());
    const release = bed.scratch.hold("remove");
    await bed.pool.close(id);
    expect(await stateOf(bed, id)).toBe("closed");
    const order: string[] = [];
    const disposing = bed.pool.dispose().then(() => order.push("disposed"));
    await settled();
    order.push("released");
    release();
    await disposing;
    expect(order).toEqual(["released", "disposed"]);
  });

  test("A writing role causes no removal", async () => {
    bed = await createBed({ tier: "broad" });
    const id = await openIdle(
      bed,
      scoutRequest({
        role: "implementer",
        work: { kind: "implementer", difficulty: "medium", tags: [], files: [], fixRound: 0 },
      }),
    );
    await bed.pool.close(id);
    await bed.pool.dispose();
    expect(bed.scratch.calls).toEqual([]);
  });
});

describe("interrupt and stop", () => {
  test("Interrupt stops subagents", async () => {
    bed = await createBed({
      models: [
        { id: "model-a", tier: "deep" },
        { id: "model-b", tier: "basic" },
      ],
    });
    const main = await openIdle(bed, mainRequest());
    const sub = await openIdle(bed, scoutRequest());
    await running(main);
    await running(sub);
    const done = await bed.pool.interrupt(main);
    expect(done.ok).toBe(true);
    await until(async () => (await stateOf(bed, sub)) === "closed");
    await until(async () => (await stateOf(bed, main)) === "idle");
  });

  const startTurn = async (id: SessionId) => {
    await enqueueOk(bed, id, "instruction", "go");
    await until(async () => (await stateOf(bed, id)) === "running");
  };

  test("Interrupt is told apart from a close", async () => {
    bed = await createBed({
      models: [
        { id: "model-broad", tier: "broad" },
        { id: "model-deep", tier: "deep" },
      ],
    });
    const main = await openIdle(bed, mainRequest());
    const interrupted = await openIdle(bed, implementerRequest({ taskId: "t-1" }));
    const stopped = await openIdle(bed, implementerRequest({ taskId: "t-2" }));
    await startTurn(main);
    await startTurn(interrupted);
    await startTurn(stopped);
    await bed.pool.close(stopped);
    await bed.pool.interrupt(main);
    // The stop goes on after the interrupt has answered.
    await until(() => endedReasons(bed, interrupted).length > 0);
    expect((await bed.repo.find(interrupted))?.endReason).toBe("interrupted");
    expect((await bed.repo.find(stopped))?.endReason).toBe("closed");
    expect(endedReasons(bed, interrupted)).toEqual(["closed"]);
    expect(endedReasons(bed, stopped)).toEqual(["closed"]);
  });

  test("Interrupt of an idle session does nothing", async () => {
    bed = await createBed({ tier: "deep" });
    const main = await openIdle(bed, mainRequest());
    expect((await bed.pool.interrupt(main)).ok).toBe(true);
    expect(await stateOf(bed, main)).toBe("idle");
  });

  test("Token is refused after close", async () => {
    bed = await createBed();
    const id = await openIdle(bed, scoutRequest());
    const token = tokenOf(bed, id);
    expect((await bed.pool.close(id)).ok).toBe(true);
    expect(bed.tokens.resolve(token)).toBeUndefined();
    expect(await stateOf(bed, id)).toBe("closed");
    expect(bed.deps.pools.slots.held()).toHaveLength(0);
  });

  test("Stopped session refuses Inputs", async () => {
    bed = await createBed();
    const id = await openIdle(bed, scoutRequest());
    await bed.pool.close(id);
    const input = await enqueueOk(bed, id, "instruction", "late");
    await Bun.sleep(30);
    expect(bed.port.delivered(id)).toHaveLength(0);
    const got = await bed.queue.get(input.id);
    expect(got.ok && got.value.state).toBe("queued");
  });

  test("Stopping a pending session", async () => {
    bed = await createBed({ originSet: false });
    const id = await openOk(bed, scoutRequest());
    expect((await bed.pool.close(id)).ok).toBe(true);
    bed.origin.set("http://127.0.0.1:1");
    await Bun.sleep(30);
    expect(await stateOf(bed, id)).toBe("closed");
    expect(bed.port.requestOf(id)).toBeUndefined();
  });

  test("stop during a pending wake", async () => {
    bed = await createBed({ totalSessions: 1 });
    const blocker = await openIdle(bed, scoutRequest({ taskId: "a" }));
    const target = await openIdle(bed, scoutRequest({ taskId: "b" }));
    await running(blocker);
    await enqueueOk(bed, target, "signal", "wake");
    await bed.pool.close(target);
    bed.port.finishTurn(blocker);
    await Bun.sleep(40);
    expect(bed.port.delivered(target)).toHaveLength(0);
    expect(await stateOf(bed, target)).toBe("closed");
  });

  test("Stopping a closed session does nothing", async () => {
    bed = await createBed();
    const id = await openIdle(bed, scoutRequest());
    await bed.pool.close(id);
    expect((await bed.pool.close(id)).ok).toBe(true);
    const unknown = await bed.pool.close("session-zzz" as never);
    expect(!unknown.ok && unknown.error.code).toBe("session-not-found");
  });

  test("Replacement keeps the brief", async () => {
    bed = await createBed({ tier: "deep" });
    const brief = { kind: "change-main", name: "Billing" } as const;
    const old = await openIdle(bed, mainRequest({ brief }));
    const next = await bed.pool.replace(old, 2);
    expect(next.ok).toBe(true);
    if (!next.ok) return;
    expect((await bed.repo.find(next.value))?.brief).toEqual(brief);
    await until(() => bed.decider.requests.length === 2);
    expect(bed.decider.requests[1]).toMatchObject({ brief });
  });

  test("Replace moves unread Inputs", async () => {
    bed = await createBed({ tier: "deep" });
    const old = await openIdle(bed, mainRequest());
    await running(old);
    const token = tokenOf(bed, old);
    const queued = await enqueueOk(bed, old, "notice", "unread");
    const next = await bed.pool.replace(old, 2);
    expect(next.ok).toBe(true);
    if (!next.ok) return;
    await until(async () => (await stateOf(bed, old)) === "closed");
    expect(bed.tokens.resolve(token)).toBeUndefined();
    const moved = await bed.queue.get(queued.id);
    expect(moved.ok && moved.value.sessionId).toBe(next.value);
    const inbox = await bed.queue.list({ sessionId: next.value });
    expect(inbox.map((i) => i.idempotencyKey)).toContain(`session:${next.value}:handoff`);
    // The handoff instruction wakes the replacement and reaches its agent.
    await until(() => bed.port.delivered(next.value).some((d) => d.text.includes(old)));
  });
});

describe("stop bound", () => {
  const STOP_BOUND_MS = 10_000;

  /** A session with a running turn whose agent does not answer the next delivery. */
  async function hung(request = scoutRequest()) {
    bed = await createBed({ tier: "deep", totalSessions: 1 });
    const id = await openIdle(bed, request);
    await running(id);
    const release = bed.port.holdDeliveries();
    const log: string[] = [];
    const deliver = bed.port.deliver.bind(bed.port);
    bed.port.deliver = async (s, input) => {
      log.push("delivery asked");
      const sent = await deliver(s, input);
      log.push("delivery ended");
      return sent;
    };
    const close = bed.port.close.bind(bed.port);
    bed.port.close = (s) => {
      log.push("close");
      return close(s);
    };
    const sending = enqueueOk(bed, id, "instruction", "more");
    await until(() => log.length === 1);
    return { id, release, log, sending };
  }

  /** Asks to stop `id` and resolves once the stop waits for the session's chain. */
  async function askStop(id: SessionId) {
    const before = bed.timers.pending();
    const stopped = bed.pool.close(id);
    await until(() => bed.timers.pending() > before);
    return { stopped, before };
  }

  test("Stop of a hung agent", async () => {
    const { id, sending } = await hung();
    const { stopped, before } = await askStop(id);
    bed.timers.tick(STOP_BOUND_MS);
    expect((await stopped).ok).toBe(true);
    expect(await stateOf(bed, id)).toBe("closed");
    expect(endedReasons(bed, id)).toEqual(["closed"]);
    expect(await bed.port.state(id)).toEqual({ ok: true, value: "closed" });
    expect(bed.deps.pools.slots.held()).toHaveLength(0);
    expect(bed.timers.pending()).toBeLessThanOrEqual(before);
    await sending;
  });

  test("Slow agent is not killed", async () => {
    const { id, release, log, sending } = await hung();
    const { stopped } = await askStop(id);
    bed.timers.tick(STOP_BOUND_MS - 1000);
    release();
    await stopped;
    await sending;
    bed.timers.tick(STOP_BOUND_MS);
    expect(log).toEqual(["delivery asked", "delivery ended", "close"]);
    expect(await stateOf(bed, id)).toBe("closed");
  });

  test("Interrupt of a hung agent", async () => {
    const { id, release, log, sending } = await hung(mainRequest());
    expect((await bed.pool.interrupt(id)).ok).toBe(true);
    bed.timers.tick(STOP_BOUND_MS);
    await settled();
    expect(log).toEqual(["delivery asked"]);
    expect(endedReasons(bed, id)).toEqual([]);
    release();
    await sending;
  });
});
