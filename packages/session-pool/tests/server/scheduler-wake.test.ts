import { describe, expect, test } from "bun:test";
import { idOf, type SessionId } from "@livespec/contracts";
import { ManualClock, noopLogger } from "@livespec/contracts/fakes";
import { createScheduler, type SlotOrderOf } from "../../src/server/scheduler.ts";
import { recordingLogger } from "../testing/index.ts";
import { gate } from "../testing/support.ts";

const A = idOf("session", "a");
const B = idOf("session", "b");

function setup() {
  const clock = new ManualClock(new Date("2026-12-15T10:00:00Z"));
  const served: SessionId[] = [];
  const scheduler = createScheduler(
    clock,
    noopLogger,
    () => ({
      wake: async (s) => {
        served.push(s);
        return "served";
      },
      launch: async () => "dropped",
    }),
    async (_s, _kind) => ({
      tier: 1,
      priority: "normal",
      subjectStart: clock.now(),
      paused: false,
    }),
  );
  const at = (minutes: number) => new Date(clock.now().getTime() + minutes * 60_000);
  return { clock, served, scheduler, at };
}

describe("requestWake on a waiting entry", () => {
  test("keeps requestedAt", async () => {
    const { clock, served, scheduler, at } = setup();
    scheduler.requestWake(A, at(10));
    clock.advance(1000);
    scheduler.requestWake(B, at(10));
    clock.advance(1000);
    scheduler.requestWake(A, at(10));
    await scheduler.run();
    expect(served).toEqual([A, B]);
  });

  test("never clears a known warm horizon", async () => {
    const { clock, served, scheduler, at } = setup();
    scheduler.requestWake(A, at(10));
    clock.advance(1000);
    scheduler.requestWake(B, at(10));
    scheduler.requestWake(A, null);
    await scheduler.run();
    expect(served).toEqual([A, B]);
  });

  test("keeps the later warm horizon", async () => {
    const { clock, served, scheduler, at } = setup();
    scheduler.requestWake(A, at(20));
    clock.advance(1000);
    scheduler.requestWake(B, at(10));
    scheduler.requestWake(A, at(1));
    // After 5 minutes only A's kept horizon (20) and B's (10) are warm; A is older, so it goes first.
    // Had A's horizon been replaced by 1 minute, A would be cold and B would go first.
    clock.advance(5 * 60_000);
    await scheduler.run();
    expect(served).toEqual([A, B]);
  });
});

/** A scheduler whose first order read runs `first`; later ones succeed. */
function failingOnce(first: () => Promise<void>) {
  const clock = new ManualClock(new Date("2026-12-15T10:00:00Z"));
  const served: SessionId[] = [];
  const logger = recordingLogger();
  let reads = 0;
  const orderOf: SlotOrderOf = async () => {
    reads += 1;
    if (reads === 1) await first();
    return { tier: 1, priority: "normal", subjectStart: clock.now(), paused: false };
  };
  const scheduler = createScheduler(
    clock,
    logger,
    () => ({
      wake: async (s) => {
        served.push(s);
        return "served";
      },
      launch: async () => "dropped",
    }),
    orderOf,
  );
  return { served, scheduler, logger };
}

describe("a failed run", () => {
  test("rejects, and the next run serves the request", async () => {
    const { served, scheduler, logger } = failingOnce(async () => {
      throw new Error("no order");
    });
    scheduler.requestWake(A, null);
    await expect(scheduler.run()).rejects.toThrow("no order");
    await scheduler.idle();
    await scheduler.run();
    expect(served).toEqual([A]);
    expect(logger.logs).toEqual([]);
  });

  test("makes one more pass when another run was asked for meanwhile", async () => {
    const held = gate();
    const { served, scheduler, logger } = failingOnce(async () => {
      await held.opened;
      throw new Error("no order");
    });
    scheduler.requestWake(A, null);
    const first = scheduler.run();
    const second = scheduler.run();
    held.open();
    await Promise.all([first, second]);
    await scheduler.idle();
    expect(served).toEqual([A]);
    expect(logger.logs).toEqual([
      { level: "warn", msg: "scheduler pass failed", fields: { error: "Error" } },
    ]);
  });
});
