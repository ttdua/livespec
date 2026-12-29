import { afterEach, describe, expect, test } from "bun:test";
import { idOf, type SessionId } from "@livespec/contracts";
import { ManualClock, noopLogger } from "@livespec/contracts/fakes";
import { createScheduler } from "../../src/server/scheduler.ts";
import { createBed, type Bed } from "../testing/index.ts";
import { enqueueOk, openIdle, openOk, scoutRequest, stateOf, until } from "../testing/support.ts";

test("a launch requested again keeps its place", async () => {
  const clock = new ManualClock(new Date("2026-12-15T10:00:00Z"));
  const subjectStart = clock.now();
  const served: SessionId[] = [];
  const scheduler = createScheduler(
    clock,
    noopLogger,
    () => ({
      wake: async () => "dropped",
      launch: async (s) => {
        served.push(s);
        return "served";
      },
    }),
    async () => ({ tier: 3, priority: "normal", subjectStart, paused: false }),
  );
  const [early, late] = [idOf("session", "s-early"), idOf("session", "s-late")];
  scheduler.requestLaunch(early);
  clock.advance(1000);
  scheduler.requestLaunch(late);
  clock.advance(1000);
  scheduler.requestLaunch(early);
  await scheduler.run();
  expect(served).toEqual([early, late]);
});

describe("scheduler", () => {
  let bed: Bed;
  afterEach(async () => {
    await bed.pool.dispose();
    await bed.dispose();
  });

  test("Wake goes before a launch", async () => {
    bed = await createBed({ totalSessions: 1 });
    const running = await openIdle(bed, scoutRequest({ taskId: "a" }));
    // Free the only slot long enough to park a second idle session.
    const idle = await openIdle(bed, scoutRequest({ taskId: "b" }));
    await enqueueOk(bed, running, "signal", "work");
    await until(async () => (await stateOf(bed, running)) === "running");
    const waiting = await openOk(bed, scoutRequest({ taskId: "c" }));
    await enqueueOk(bed, idle, "signal", "wake me");
    expect(bed.port.delivered(idle)).toHaveLength(0);
    bed.port.finishTurn(running);
    await until(() => bed.port.delivered(idle).length === 1);
    expect(await stateOf(bed, waiting)).toBe("pending");
  });

  test("User Input uses the reserved slot", async () => {
    bed = await createBed({ totalSessions: 1 });
    const running = await openIdle(bed, scoutRequest({ taskId: "a" }));
    const other = await openIdle(bed, scoutRequest({ taskId: "b" }));
    await enqueueOk(bed, running, "signal", "work");
    await until(async () => (await stateOf(bed, running)) === "running");
    await enqueueOk(bed, other, "instruction", "hello");
    await until(() => bed.port.delivered(other).length === 1);
  });

  test("Warm cache goes first", async () => {
    bed = await createBed({ totalSessions: 1 });
    const cold = await openIdle(bed, scoutRequest({ taskId: "cold" }));
    const warm = await openIdle(bed, scoutRequest({ taskId: "warm" }));
    const blocker = await openIdle(bed, scoutRequest({ taskId: "blocker" }));
    for (const [s, ago] of [
      [cold, 40],
      [warm, 5],
    ] as const) {
      await bed.repo.setState(s, "idle", {
        warmUntil: new Date(bed.clock.now().getTime() + (30 - ago) * 60_000),
      });
    }
    await enqueueOk(bed, blocker, "signal", "work");
    await until(async () => (await stateOf(bed, blocker)) === "running");
    await enqueueOk(bed, cold, "signal", "cold");
    await enqueueOk(bed, warm, "signal", "warm");
    bed.port.finishTurn(blocker);
    await until(() => bed.port.delivered(warm).length === 1);
    expect(bed.port.delivered(cold)).toHaveLength(0);
  });
});
