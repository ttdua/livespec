import { expect, test } from "bun:test";
import type { Scheduler } from "@livespec/store";
import { createShippingWatcher, SYNC_INTERVAL_MS } from "../../src/server/watcher.ts";
import { recordingLogger, setupShipping } from "./test-support.ts";

class ManualScheduler implements Scheduler {
  timers: { callback: () => void; delayMs: number }[] = [];

  schedule(callback: () => void, delayMs: number): () => void {
    const timer = { callback, delayMs };
    this.timers.push(timer);
    return () => {
      this.timers = this.timers.filter((t) => t !== timer);
    };
  }

  /** Runs the armed timers and returns their delays. */
  fire(): number[] {
    const due = this.timers;
    this.timers = [];
    for (const t of due) t.callback();
    return due.map((t) => t.delayMs);
  }
}

/** A `sync` whose runs end when the test says so. */
function manualSync() {
  const runs: PromiseWithResolvers<void>[] = [];
  return {
    runs,
    sync: () => {
      const run = Promise.withResolvers<void>();
      runs.push(run);
      return run.promise;
    },
  };
}

const settle = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

test("runs at start and 30 seconds after each run ended, never two at once", async () => {
  const scheduler = new ManualScheduler();
  const service = manualSync();
  const watcher = createShippingWatcher({ service, scheduler, logger: recordingLogger() });
  watcher.start();
  watcher.start();
  expect(service.runs).toHaveLength(1);
  expect(scheduler.timers).toEqual([]);
  service.runs[0]?.resolve();
  await settle();
  expect(SYNC_INTERVAL_MS).toBe(30_000);
  expect(scheduler.fire()).toEqual([30_000]);
  expect(service.runs).toHaveLength(2);
  expect(scheduler.timers).toEqual([]);
  service.runs[1]?.resolve();
  await watcher.stop();
});

test("a failed run is logged and the next one still comes", async () => {
  const scheduler = new ManualScheduler();
  const service = manualSync();
  const logger = recordingLogger();
  const watcher = createShippingWatcher({ service, scheduler, logger });
  watcher.start();
  service.runs[0]?.reject(new TypeError("token secret-token"));
  await settle();
  expect(logger.logs).toEqual([
    { level: "error", msg: "shipping synchronisation failed", fields: { error: "TypeError" } },
  ]);
  scheduler.fire();
  expect(service.runs).toHaveLength(2);
  service.runs[1]?.resolve();
  await watcher.stop();
});

test("stop waits for the running synchronisation and schedules no other", async () => {
  const scheduler = new ManualScheduler();
  const service = manualSync();
  const watcher = createShippingWatcher({ service, scheduler, logger: recordingLogger() });
  watcher.start();
  let stopped = false;
  const stopping = (async () => {
    await watcher.stop();
    stopped = true;
  })();
  await settle();
  expect(stopped).toBe(false);
  service.runs[0]?.resolve();
  await stopping;
  expect(scheduler.timers).toEqual([]);
});

test("a start during the last run of a stopped watcher keeps it going", async () => {
  const scheduler = new ManualScheduler();
  const service = manualSync();
  const watcher = createShippingWatcher({ service, scheduler, logger: recordingLogger() });
  watcher.start();
  const stopping = watcher.stop();
  watcher.start();
  expect(service.runs).toHaveLength(1);
  service.runs[0]?.resolve();
  await stopping;
  expect(scheduler.timers).toHaveLength(1);
  await watcher.stop();
});

test("Stopped watcher reads nothing", async () => {
  const h = await setupShipping();
  try {
    await h.approve(1);
    const scheduler = new ManualScheduler();
    const watcher = createShippingWatcher({ service: h.service, scheduler, logger: h.logger });
    watcher.start();
    await watcher.stop();
    const calls = h.shipForge.calls.length;
    expect(calls).toBeGreaterThan(0);
    h.clock.advance(600_000);
    expect(scheduler.fire()).toEqual([]);
    expect(h.shipForge.calls).toHaveLength(calls);
  } finally {
    await h.dispose();
  }
});
