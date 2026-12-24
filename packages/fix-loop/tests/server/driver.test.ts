import { describe, expect, test } from "bun:test";
import { createDriver } from "../../src/server/driver.ts";
import { recordingTimers, recordingLogger } from "./recording.ts";

type Gate = { promise: Promise<void>; open(): void };
function gate(): Gate {
  const { promise, resolve } = Promise.withResolvers<void>();
  return { promise, open: () => resolve() };
}

function setup(step: (key: string, calls: string[]) => Promise<"again" | "wait">) {
  const calls: string[] = [];
  const failed: string[] = [];
  const timers = recordingTimers();
  const logger = recordingLogger();
  const driver = createDriver({
    step: (key) => {
      calls.push(key);
      return step(key, calls);
    },
    failed: async (key) => void failed.push(key),
    timers,
    logger,
  });
  return { driver, calls, failed, timers, logger };
}

const wait = async () => "wait" as const;

describe("fix loop driver", () => {
  test("a step that throws once the driver is disposed does not run failed", async () => {
    const held = gate();
    const { driver, calls, failed, timers } = setup(async (_key, made) => {
      if (made.length === 4) await held.promise;
      throw new Error("store closed");
    });
    driver.open();
    driver.request("a");
    await driver.idle();
    for (let retry = 0; retry < 2; retry++) {
      timers.runPending();
      await driver.idle();
    }
    timers.runPending();
    await Promise.resolve();
    expect(calls).toHaveLength(4);
    const disposed = driver.dispose();
    held.open();
    await disposed;
    expect(failed).toEqual([]);
  });

  test("nothing runs before open, and requests made before it are kept", async () => {
    const { driver, calls } = setup(wait);
    driver.request("a");
    driver.request("a");
    await driver.idle();
    expect(calls).toEqual([]);
    driver.open();
    await driver.idle();
    expect(calls).toEqual(["a"]);
  });

  test("one step at a time per key, and a request during a step runs one more", async () => {
    const held = gate();
    let running = 0;
    let most = 0;
    const { driver, calls } = setup(async () => {
      running += 1;
      most = Math.max(most, running);
      await held.promise;
      running -= 1;
      return "wait";
    });
    driver.open();
    driver.request("a");
    await Promise.resolve();
    driver.request("a");
    driver.request("a");
    held.open();
    await driver.idle();
    expect(calls).toEqual(["a", "a"]);
    expect(most).toBe(1);
  });

  test("keys do not wait for each other", async () => {
    const held = gate();
    const { driver, calls } = setup(async (key) => {
      if (key === "a") await held.promise;
      return "wait";
    });
    driver.open();
    driver.request("a");
    driver.request("b");
    await Promise.resolve();
    await Promise.resolve();
    expect(calls).toEqual(["a", "b"]);
    held.open();
    await driver.idle();
  });

  test("a step that answers again runs again", async () => {
    const { driver, calls } = setup(async (_key, seen) => (seen.length < 3 ? "again" : "wait"));
    driver.open();
    driver.request("a");
    await driver.idle();
    expect(calls).toHaveLength(3);
  });

  test("a thrown step is retried after 1, 5 and 30 seconds, then failed runs", async () => {
    const { driver, calls, failed, timers, logger } = setup(async () => {
      throw new Error("secret text");
    });
    driver.open();
    driver.request("a");
    await driver.idle();
    for (let i = 0; i < 3; i++) {
      driver.request("a");
      await driver.idle();
      expect(calls).toHaveLength(i + 1);
      expect(failed).toEqual([]);
      timers.runPending();
      await driver.idle();
    }
    expect(timers.delays).toEqual([1000, 5000, 30_000]);
    expect(calls).toHaveLength(4);
    expect(failed).toEqual(["a"]);
    expect(timers.pending()).toBe(0);
    expect(JSON.stringify(logger.logs)).not.toContain("secret text");
  });

  test("a step that succeeds starts the retry count again", async () => {
    const { driver, timers } = setup(async (_key, seen) => {
      if (seen.length === 2) return "wait";
      throw new Error("boom");
    });
    driver.open();
    driver.request("a");
    await driver.idle();
    timers.runPending();
    await driver.idle();
    driver.request("a");
    await driver.idle();
    expect(timers.delays).toEqual([1000, 1000]);
  });

  test("a failed handler that throws is logged and other keys go on", async () => {
    const timers = recordingTimers();
    const logger = recordingLogger();
    const calls: string[] = [];
    const driver = createDriver({
      step: async (key) => {
        calls.push(key);
        if (key === "a") throw new Error("boom");
        return "wait";
      },
      failed: async () => {
        throw new Error("also boom");
      },
      timers,
      logger,
    });
    driver.open();
    driver.request("a");
    await driver.idle();
    for (let i = 0; i < 3; i++) {
      timers.runPending();
      await driver.idle();
    }
    driver.request("b");
    await driver.idle();
    expect(calls.at(-1)).toBe("b");
    expect(logger.logs.some((l) => l.fields?.["code"] === "halt-failed")).toBe(true);
  });

  test("dispose waits for the running step and starts none", async () => {
    const held = gate();
    let done = false;
    const { driver, calls, timers } = setup(async () => {
      await held.promise;
      done = true;
      return "again";
    });
    driver.open();
    driver.request("a");
    await Promise.resolve();
    const disposing = driver.dispose();
    driver.request("b");
    held.open();
    await disposing;
    expect(done).toBe(true);
    expect(calls).toEqual(["a"]);
    expect(timers.pending()).toBe(0);
  });

  test("dispose cancels an armed retry", async () => {
    const { driver, timers } = setup(async () => {
      throw new Error("boom");
    });
    driver.open();
    driver.request("a");
    await driver.idle();
    await driver.dispose();
    expect(timers.pending()).toBe(0);
  });

  test("runNow cancels an armed retry, runs at once and counts failures afresh", async () => {
    const { driver, calls, timers } = setup(async () => {
      throw new Error("boom");
    });
    driver.open();
    driver.request("a");
    await driver.idle();
    timers.runPending();
    await driver.idle();
    driver.runNow("a");
    await driver.idle();
    expect(calls).toHaveLength(3);
    expect(timers.delays).toEqual([1000, 5000, 1000]);
    expect(timers.pending()).toBe(1);
  });

  test("runNow during a step that throws runs the next one without a delay", async () => {
    const held = gate();
    const { driver, calls, timers } = setup(async (_key, seen) => {
      if (seen.length > 1) return "wait";
      await held.promise;
      throw new Error("boom");
    });
    driver.open();
    driver.request("a");
    await Promise.resolve();
    driver.runNow("a");
    held.open();
    await driver.idle();
    expect(calls).toHaveLength(2);
    expect(timers.delays).toEqual([]);
  });

  test("runNow before open is kept", async () => {
    const { driver, calls } = setup(wait);
    driver.runNow("a");
    driver.open();
    await driver.idle();
    expect(calls).toEqual(["a"]);
  });

  test("retryLater runs the key again after the longest delay, failing into failed at once", async () => {
    const timers = recordingTimers();
    const failed: string[] = [];
    let tries = 0;
    const driver = createDriver({
      step: async () => {
        tries += 1;
        throw new Error("boom");
      },
      failed: async (key) => {
        failed.push(key);
        driver.retryLater(key);
      },
      timers,
      logger: recordingLogger(),
    });
    driver.open();
    driver.request("a");
    await driver.idle();
    for (let i = 0; i < 5; i++) {
      timers.runPending();
      await driver.idle();
    }
    expect(timers.delays).toEqual([1000, 5000, 30_000, 30_000, 30_000, 30_000]);
    expect(tries).toBe(6);
    expect(failed).toEqual(["a", "a", "a"]);
    await driver.dispose();
    expect(timers.pending()).toBe(0);
  });

  test("a failed handler that throws is run again after the longest delay", async () => {
    const timers = recordingTimers();
    let handled = 0;
    const driver = createDriver({
      step: async () => {
        throw new Error("boom");
      },
      failed: async () => {
        handled += 1;
        throw new Error("also boom");
      },
      timers,
      logger: recordingLogger(),
    });
    driver.open();
    driver.request("a");
    await driver.idle();
    for (let i = 0; i < 4; i++) {
      timers.runPending();
      await driver.idle();
    }
    expect(handled).toBe(2);
    expect(timers.delays).toEqual([1000, 5000, 30_000, 30_000, 30_000]);
    await driver.dispose();
  });

  test("retryLater does not delay a runNow that arrived while failed was running", async () => {
    const timers = recordingTimers();
    const held = gate();
    const entered = gate();
    let tries = 0;
    const driver = createDriver({
      step: async () => {
        tries += 1;
        if (tries <= 4) throw new Error("boom");
        return "wait";
      },
      failed: async (key) => {
        entered.open();
        await held.promise;
        driver.retryLater(key);
      },
      timers,
      logger: recordingLogger(),
    });
    driver.open();
    driver.request("a");
    await driver.idle();
    for (let i = 0; i < 2; i++) {
      timers.runPending();
      await driver.idle();
    }
    timers.runPending();
    await entered.promise;
    driver.runNow("a");
    held.open();
    await driver.idle();
    expect(tries).toBe(5);
    expect(timers.pending()).toBe(0);
  });
});
