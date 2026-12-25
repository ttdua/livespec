import { afterEach, describe, expect, test } from "bun:test";
import { domainError, err, idOf, type SessionId } from "@livespec/contracts";
import { ManualClock } from "@livespec/contracts/fakes";
import { createScheduler } from "../../src/server/scheduler.ts";
import { createBed, recordingLogger, type Bed } from "../testing/index.ts";
import {
  endedReasons,
  enqueueOk,
  openIdle,
  openOk,
  schedulerPass,
  scoutRequest,
  stateOf,
  until,
} from "../testing/support.ts";

let bed: Bed;

type Failures = { fail(times: number): void; calls(): number };

/** Wraps a call so that its next `times` calls after `fail` throw; `calls` counts since then. */
function failable<A extends unknown[], R>(
  call: (...args: A) => Promise<R>,
): Failures & { call: (...args: A) => Promise<R> } {
  let left = 0;
  let calls = 0;
  return {
    call: async (...args) => {
      calls += 1;
      if (left === 0) return call(...args);
      left -= 1;
      throw new TypeError("secret detail");
    },
    fail: (times) => {
      left = times;
      calls = 0;
    },
    calls: () => calls,
  };
}

function failSettings(times: number): Failures {
  const f = failable(bed.deps.projects.settings);
  bed.deps.projects.settings = f.call;
  f.fail(times);
  return f;
}

async function launchAfterOneFailure(failures: Failures): Promise<SessionId> {
  const id = await openOk(bed, scoutRequest());
  await until(() => failures.calls() >= 1);
  await schedulerPass(bed);
  await until(async () => (await stateOf(bed, id)) === "idle");
  return id;
}

const failedLogs = () => bed.logger.logs.filter((l) => l.msg === "scheduled request failed");

const failedLog = (sessionId: SessionId, kind: "launch" | "wake") => ({
  level: "warn",
  msg: "scheduled request failed",
  fields: { sessionId, kind, error: "TypeError" },
});

describe("a failed attempt keeps the request", () => {
  afterEach(async () => {
    await bed.pool.dispose();
    await bed.dispose();
  });

  test("Settings read fails once", async () => {
    bed = await createBed();
    await launchAfterOneFailure(failSettings(1));
  });

  test("Offer read fails once", async () => {
    bed = await createBed();
    const f = failable(bed.deps.pools.eligibleModels.bind(bed.deps.pools));
    bed.deps.pools.eligibleModels = f.call;
    f.fail(1);
    await launchAfterOneFailure(f);
  });

  test("Decided launch survives a failed read", async () => {
    bed = await createBed();
    const acquire = bed.deps.pools.slots.acquire.bind(bed.deps.pools.slots);
    let refused = false;
    bed.deps.pools.slots.acquire = async (r) => {
      if (refused) return acquire(r);
      refused = true;
      return err(domainError("no-free-slot" as const, "no free slot"));
    };
    const id = await openOk(bed, scoutRequest());
    await until(() => refused);
    const f = failSettings(1);
    await schedulerPass(bed);
    expect(f.calls()).toBe(1);
    await schedulerPass(bed);
    await until(async () => (await stateOf(bed, id)) === "idle");
    expect(bed.decider.requests).toHaveLength(1);
  });

  test("Wake survives a failed slot request", async () => {
    bed = await createBed();
    const id = await openIdle(bed, scoutRequest());
    const f = failable(bed.deps.pools.slots.acquire.bind(bed.deps.pools.slots));
    bed.deps.pools.slots.acquire = f.call;
    f.fail(1);
    await enqueueOk(bed, id, "signal", "work");
    await until(() => f.calls() >= 1);
    await schedulerPass(bed);
    await until(() => bed.port.delivered(id).length === 1);
    await schedulerPass(bed);
    expect(bed.port.delivered(id)).toHaveLength(1);
    expect(failedLogs()).toEqual([failedLog(id, "wake")]);
  });

  test("Wake survives a failure after its slot", async () => {
    bed = await createBed();
    const id = await openIdle(bed, scoutRequest());
    const f = failable(bed.deps.queue.list.bind(bed.deps.queue));
    bed.deps.queue.list = f.call;
    const { acquire, release } = bed.deps.pools.slots;
    let failed = false;
    bed.deps.pools.slots.acquire = async (r) => {
      const slot = await acquire(r);
      if (!failed) f.fail(1);
      failed = true;
      return slot;
    };
    const heldAfterRelease: number[] = [];
    bed.deps.pools.slots.release = (s) => {
      release(s);
      heldAfterRelease.push(bed.pools.slots.held().length);
    };
    await enqueueOk(bed, id, "signal", "work");
    await until(() => failedLogs().length === 1);
    expect(heldAfterRelease[0]).toBe(0);
    await schedulerPass(bed);
    await until(() => bed.port.delivered(id).length === 1);
    await schedulerPass(bed);
    expect(bed.port.delivered(id)).toHaveLength(1);
  });

  test("Lasting failure is tried once per run", async () => {
    bed = await createBed();
    const f = failSettings(Infinity);
    const id = await openOk(bed, scoutRequest());
    await schedulerPass(bed);
    const before = f.calls();
    const logged = failedLogs().length;
    await schedulerPass(bed);
    expect(f.calls()).toBe(before + 1);
    expect(failedLogs()).toHaveLength(logged + 1);
    expect(failedLogs().at(-1)).toEqual(failedLog(id, "launch"));
    expect(await stateOf(bed, id)).toBe("pending");
  });

  test("Stopped session is not tried again", async () => {
    bed = await createBed();
    const f = failSettings(Infinity);
    const id = await openOk(bed, scoutRequest());
    await schedulerPass(bed);
    const before = f.calls();
    expect((await bed.pool.close(id)).ok).toBe(true);
    await schedulerPass(bed);
    expect(f.calls()).toBe(before);
    expect(await stateOf(bed, id)).toBe("closed");
  });

  test("Failure after the slot ends the launch", async () => {
    bed = await createBed();
    const f = failable(bed.deps.mcp.planSession.bind(bed.deps.mcp));
    bed.deps.mcp.planSession = f.call;
    f.fail(1);
    const id = await openOk(bed, scoutRequest());
    await until(async () => (await stateOf(bed, id)) === "failed");
    await schedulerPass(bed);
    expect(f.calls()).toBe(1);
    expect(endedReasons(bed, id)).toEqual(["failed"]);
    expect(bed.pools.slots.held()).toEqual([]);
  });
});

describe("a failed attempt in the scheduler", () => {
  test("Failed request does not hold up the others", async () => {
    const clock = new ManualClock(new Date("2026-12-15T10:00:00Z"));
    const [broken, fine] = [idOf("session", "a"), idOf("session", "b")];
    const attempts: SessionId[] = [];
    const scheduler = createScheduler(
      clock,
      recordingLogger(),
      () => ({
        wake: async () => "dropped",
        launch: async (s) => {
          attempts.push(s);
          if (s === broken) throw new Error("unreadable");
          return "served";
        },
      }),
      async () => ({ tier: 1, priority: "normal", subjectStart: clock.now(), paused: false }),
    );
    scheduler.requestLaunch(broken);
    scheduler.requestLaunch(fine);
    await scheduler.run();
    expect(attempts).toEqual([broken, fine, broken]);
    await scheduler.run();
    expect(attempts).toEqual([broken, fine, broken, broken]);
  });
});
