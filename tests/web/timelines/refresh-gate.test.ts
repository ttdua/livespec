import { expect, test } from "bun:test";
import { createRefreshGate } from "../../../apps/web/src/lib/features/timelines/domain.ts";

/** A timer driven by hand: `fire` runs what is pending, unless it was cancelled. */
function handTimer() {
  const pending = new Set<() => void>();
  const delays: number[] = [];
  return {
    delays,
    pending,
    after(ms: number, f: () => void) {
      delays.push(ms);
      pending.add(f);
      return () => {
        pending.delete(f);
      };
    },
    fire() {
      const due = [...pending];
      pending.clear();
      for (const f of due) f();
    },
  };
}

/** Lets every queued microtask run. */
const settle = () => new Promise<void>((done) => setImmediate(done));

/** A gate over a refresh that ends only when the test says so. */
function controlled() {
  const calls: PromiseWithResolvers<void>[] = [];
  const timer = handTimer();
  const gate = createRefreshGate(() => {
    const call = Promise.withResolvers<void>();
    calls.push(call);
    return call.promise;
  }, timer.after);
  return { gate, calls, timer };
}

test("tokens during a refresh cause one more", async () => {
  const { gate, calls } = controlled();
  const done = gate.request("1");
  void gate.request("2");
  void gate.request("3");
  expect(calls).toHaveLength(1);
  calls[0]?.resolve();
  await calls[0]?.promise;
  await Promise.resolve();
  expect(calls).toHaveLength(2);
  calls[1]?.resolve();
  await done;
  expect(calls).toHaveLength(2);
});

test("the same token refreshes once", async () => {
  let runs = 0;
  const gate = createRefreshGate(async () => {
    runs += 1;
  }, handTimer().after);
  await gate.request("1");
  await gate.request("1");
  expect(runs).toBe(1);
  await gate.request("2");
  expect(runs).toBe(2);
});

test("a failed refresh runs again on the next token, also the same one", async () => {
  let runs = 0;
  const gate = createRefreshGate(async () => {
    runs += 1;
    if (runs === 1) throw new Error("offline");
  }, handTimer().after);
  await gate.request("1");
  expect(runs).toBe(1);
  await gate.request("1");
  expect(runs).toBe(2);
});

test("a token that arrived during a failed refresh is not lost", async () => {
  const { gate, calls } = controlled();
  const done = gate.request("1");
  void gate.request("2");
  calls[0]?.reject(new Error("offline"));
  await calls[0]?.promise.catch(() => undefined);
  await Promise.resolve();
  expect(calls).toHaveLength(2);
  calls[1]?.resolve();
  await done;
});

test("a token that arrives while a refresh is ending is not lost", async () => {
  // The number of microtasks between the end of `run` and the gate being idle is its own business.
  for (let gap = 0; gap < 8; gap++) {
    const seen: string[] = [];
    let latest = "1";
    const gate = createRefreshGate(async () => {
      seen.push(latest);
    }, handTimer().after);
    const first = gate.request("1");
    for (let i = 0; i < gap; i++) await Promise.resolve();
    latest = "2";
    await gate.request("2");
    await first;
    expect(seen.at(-1)).toBe("2");
  }
});

test("a refresh that throws at once does not block the next token", async () => {
  let runs = 0;
  const gate = createRefreshGate(() => {
    runs += 1;
    throw new Error("offline");
  }, handTimer().after);
  await gate.request("1");
  await gate.request("2");
  expect(runs).toBe(2);
});

/** A gate whose first `failing` refreshes fail. */
function flaky(failing: number) {
  const timer = handTimer();
  let runs = 0;
  const gate = createRefreshGate(async () => {
    runs += 1;
    if (runs <= failing) throw new Error("offline");
  }, timer.after);
  return { gate, timer, runs: () => runs };
}

test("a failed refresh of the last token is retried until it succeeds", async () => {
  const { gate, timer, runs } = flaky(2);
  await gate.request("1");
  expect(timer.delays).toEqual([1000]);
  timer.fire();
  await settle();
  expect(timer.delays).toEqual([1000, 2000]);
  timer.fire();
  await settle();
  expect(runs()).toBe(3);
  expect(timer.pending.size).toBe(0);
  await gate.request("1");
  expect(runs()).toBe(3);
});

test("it gives up after 3 retries", async () => {
  const { gate, timer, runs } = flaky(Number.POSITIVE_INFINITY);
  await gate.request("1");
  for (let i = 0; i < 5; i++) {
    timer.fire();
    await settle();
  }
  expect(timer.delays).toEqual([1000, 2000, 4000]);
  expect(runs()).toBe(4);
});

test("a new token cancels the pending retry and resets the count", async () => {
  const { gate, timer, runs } = flaky(3);
  await gate.request("1");
  timer.fire();
  await settle();
  await gate.request("2");
  expect(timer.delays).toEqual([1000, 2000, 1000]);
  expect(timer.pending.size).toBe(1);
  expect(runs()).toBe(3);
});

test("a success resets the count", async () => {
  const timer = handTimer();
  let fails = true;
  const gate = createRefreshGate(async () => {
    if (fails) throw new Error("offline");
  }, timer.after);
  await gate.request("1");
  fails = false;
  timer.fire();
  await settle();
  fails = true;
  await gate.request("2");
  expect(timer.delays).toEqual([1000, 1000]);
});

test("dispose cancels the pending retry and refreshes nothing more", async () => {
  const { gate, timer, runs } = flaky(9);
  await gate.request("1");
  gate.dispose();
  expect(timer.pending.size).toBe(0);
  await gate.request("2");
  expect(runs()).toBe(1);
});

test("dispose during a refresh leaves no retry and no further refresh", async () => {
  const { gate, calls, timer } = controlled();
  const done = gate.request("1");
  void gate.request("2");
  gate.dispose();
  calls[0]?.reject(new Error("offline"));
  await done;
  expect(calls).toHaveLength(1);
  expect(timer.delays).toEqual([]);
});
