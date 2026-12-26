import { expect, test } from "bun:test";
import { createOutputThrottle } from "../../src/verify/throttle.ts";

function setup() {
  const published: string[] = [];
  const timers: { fn: () => void; ms: number; cancelled: boolean }[] = [];
  let release: (() => void) | undefined;
  let gate: Promise<void> | undefined;
  const throttle = createOutputThrottle({
    intervalMs: 1000,
    schedule: (fn, ms) => {
      const t = { fn, ms, cancelled: false };
      timers.push(t);
      return () => {
        t.cancelled = true;
      };
    },
    publish: async (tail) => {
      published.push(tail);
      if (gate) await gate;
    },
    onError: () => {},
  });
  const fire = () => {
    for (const t of timers.splice(0)) if (!t.cancelled) t.fn();
  };
  const block = () => {
    gate = new Promise((r) => (release = r));
  };
  return { throttle, published, fire, timers, block, unblock: () => release?.() };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

test("first push publishes at once", async () => {
  const s = setup();
  s.throttle.push("a");
  await tick();
  expect(s.published).toEqual(["a"]);
});

test("pushes inside the window publish only the last tail when it fires", async () => {
  const s = setup();
  s.throttle.push("a");
  s.throttle.push("b");
  s.throttle.push("c");
  await tick();
  expect(s.published).toEqual(["a"]);
  s.fire();
  await tick();
  expect(s.published).toEqual(["a", "c"]);
});

test("flush publishes a pending tail and resolves after the publish", async () => {
  const s = setup();
  s.throttle.push("a");
  s.throttle.push("b");
  await tick();
  s.block();
  let done = false;
  const flushed = s.throttle.flush().then(() => (done = true));
  await tick();
  expect(s.published).toEqual(["a", "b"]);
  expect(done).toBe(false);
  s.unblock();
  await flushed;
  expect(done).toBe(true);
});

test("after close push publishes nothing and a late timer is a no-op", async () => {
  const s = setup();
  s.throttle.push("a");
  s.throttle.push("b");
  await s.throttle.flush();
  s.throttle.close();
  s.throttle.push("c");
  s.fire();
  await tick();
  expect(s.published).toEqual(["a", "b"]);
});

test("publishes are chained in order", async () => {
  const s = setup();
  s.block();
  s.throttle.push("a");
  s.throttle.push("b");
  const flushed = s.throttle.flush();
  await tick();
  expect(s.published).toEqual(["a"]);
  s.unblock();
  await flushed;
  expect(s.published).toEqual(["a", "b"]);
});

test("a failed publish is reported and the next tail is still published", async () => {
  const published: string[] = [];
  const errors: unknown[] = [];
  const failure = new Error("no event");
  const throttle = createOutputThrottle({
    intervalMs: 1000,
    schedule: () => () => {},
    publish: async (tail) => {
      if (tail === "a") throw failure;
      published.push(tail);
    },
    onError: (error) => errors.push(error),
  });
  throttle.push("a");
  throttle.push("b");
  await throttle.flush();
  expect(errors).toEqual([failure]);
  expect(published).toEqual(["b"]);
});
