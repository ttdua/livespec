import { expect, test } from "bun:test";
import { idOf, type CloneProgress } from "@livespec/contracts";
import { InMemoryEventBus, ManualClock, SequentialIdGenerator } from "@livespec/contracts/fakes";
import { createCloneEmitter, createProgressThrottle } from "../../src/workspace/clone-events.ts";
import { recordingLogger } from "../support/recording.ts";

function setup() {
  const published: number[] = [];
  const timers: { fn: () => void; ms: number; cancelled: boolean }[] = [];
  const throttle = createProgressThrottle({
    schedule: (fn, ms) => {
      const t = { fn, ms, cancelled: false };
      timers.push(t);
      return () => {
        t.cancelled = true;
      };
    },
    publish: async (p) => void published.push(p.percent),
    onError: () => {},
  });
  const fire = () => {
    for (const t of timers.splice(0)) if (!t.cancelled) t.fn();
  };
  return { throttle, published, timers, fire };
}
const at = (percent: number): CloneProgress => ({ phase: "receiving", percent });
const tick = () => new Promise((r) => setTimeout(r, 0));

test("twenty pushes in one window publish the first at once and the newest at window end", async () => {
  const s = setup();
  for (let i = 1; i <= 20; i++) s.throttle.push(at(i));
  await tick();
  expect(s.published).toEqual([1]);
  expect(s.timers[0]?.ms).toBe(250);
  s.fire();
  await tick();
  expect(s.published).toEqual([1, 20]);
});

test("flush publishes the pending newest value", async () => {
  const s = setup();
  s.throttle.push(at(1));
  s.throttle.push(at(2));
  s.throttle.push(at(3));
  await s.throttle.flush();
  expect(s.published).toEqual([1, 3]);
});

test("close stops publishing and cancels the timer", async () => {
  const s = setup();
  s.throttle.push(at(1));
  s.throttle.push(at(2));
  s.throttle.close();
  s.fire();
  s.throttle.push(at(3));
  await s.throttle.flush();
  expect(s.published).toEqual([1]);
  expect(s.timers.every((t) => t.cancelled)).toBe(true);
});

test("a push after the timer fired with nothing pending opens a new window", async () => {
  const s = setup();
  s.throttle.push(at(1));
  s.fire();
  await tick();
  expect(s.published).toEqual([1]);
  expect(s.timers.length).toBe(0);
  s.throttle.push(at(2));
  s.throttle.push(at(3));
  await tick();
  expect(s.published).toEqual([1, 2]);
  expect(s.timers.length).toBe(1);
  s.fire();
  await tick();
  expect(s.published).toEqual([1, 2, 3]);
});

test("a progress event that cannot be built is logged and the next one is published", async () => {
  const bus = new InMemoryEventBus();
  const logger = recordingLogger();
  const ids = new SequentialIdGenerator();
  const next = ids.next.bind(ids);
  let failures = 1;
  ids.next = (kind) => {
    if (failures-- > 0) throw new TypeError("no id");
    return next(kind);
  };
  const timers: (() => void)[] = [];
  const emitter = createCloneEmitter(
    {
      bus,
      ids,
      logger,
      clock: new ManualClock(new Date(0)),
      schedule: (fn) => {
        timers.push(fn);
        return () => {};
      },
    },
    idOf("project", "p1"),
    { host: "github.com", owner: "acme", name: "app" },
  );
  emitter.onProgress(at(1));
  emitter.onProgress(at(2));
  timers[0]?.();
  await tick();
  expect(logger.entries).toEqual([
    {
      level: "warn",
      msg: "clone progress event failed",
      fields: { projectId: "p1", error: "TypeError" },
    },
  ]);
  expect(bus.published.map((e) => e.payload)).toEqual([
    { repo: { host: "github.com", owner: "acme", name: "app" }, phase: "receiving", percent: 2 },
  ]);
});
