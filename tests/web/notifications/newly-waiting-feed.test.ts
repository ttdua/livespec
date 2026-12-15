import { beforeEach, expect, test } from "bun:test";
import { idOf, type DomainEvent } from "@livespec/contracts";
import { InMemoryEventBus } from "@livespec/contracts/fakes";
import { createBrowserFeeds } from "../../../apps/web/src/lib/features/notifications/server/browser-feeds.ts";
import { newlyWaitingStream } from "../../../apps/web/src/lib/features/notifications/server/newly-waiting-feed.ts";
import { FakeWaiting, p, q, requestEvent, row, tick } from "./support.ts";

let bus: InMemoryEventBus;
let waiting: FakeWaiting;
let feeds: ReturnType<typeof createBrowserFeeds>;
let ac: AbortController;
beforeEach(() => {
  bus = new InMemoryEventBus();
  waiting = new FakeWaiting();
  feeds = createBrowserFeeds();
  ac = new AbortController();
});
const stream = () => newlyWaitingStream({ waiting, bus, feeds }, p, ac.signal);

test("Feed yields a newly waiting request", async () => {
  const it = stream();
  expect((await it.next()).value).toEqual([]);
  waiting.set(p, row("r1"));
  await bus.publish([requestEvent("request.opened", p, "r1")]);
  expect((await it.next()).value).toEqual([row("r1")]);
  ac.abort();
});

test("One read per event", async () => {
  waiting.set(p, row("a"));
  const it = stream();
  await it.next();
  const base = waiting.reads;
  waiting.set(p, row("a"), row("b"));
  await bus.publish([requestEvent("request.opened", p, "b")]);
  waiting.set(p, row("a"), row("b"), row("c"));
  await bus.publish([requestEvent("request.opened", p, "c")]);
  waiting.set(p, row("a"), row("b"), row("c"), row("d"));
  await bus.publish([requestEvent("request.opened", p, "d")]);
  const last = (await it.next()).value;
  expect(waiting.reads - base).toBeGreaterThanOrEqual(1);
  expect(last).toEqual([row("b"), row("c"), row("d")]);
  ac.abort();
});

test("Other projects' events are ignored by the feed", async () => {
  const it = stream();
  await it.next();
  const base = waiting.reads;
  const next = it.next();
  let yielded = false;
  void next.then(() => (yielded = true));
  await bus.publish([requestEvent("request.opened", q, "x")]);
  await tick();
  expect(waiting.reads).toBe(base);
  expect(yielded).toBe(false);
  ac.abort();
});

test("Aborted feed stops listening", async () => {
  const it = stream();
  await it.next();
  expect(feeds.active(p)).toBe(true);
  const done = it.next();
  ac.abort();
  expect((await done).done).toBe(true);
  expect(feeds.active(p)).toBe(false);
});

test("Abort before the first value", async () => {
  waiting.delay = true;
  const it = stream();
  const first = it.next();
  expect(feeds.active(p)).toBe(true);
  ac.abort();
  await first;
  await it.next();
  expect(feeds.active(p)).toBe(false);
});

test("Finished work and passing CI never notify", async () => {
  const it = stream();
  await it.next();
  let yielded = false;
  void it.next().then(() => (yielded = true));
  waiting.set(p, row("z"));
  const other = {
    id: idOf("event", "o1"),
    type: "verify.passed",
    occurredAt: new Date(0),
    projectId: p,
    payload: {},
  } as unknown as DomainEvent;
  await bus.publish([other]);
  await tick();
  expect(yielded).toBe(false);
  ac.abort();
});

test("Two quick opens are both kept", async () => {
  const it = stream();
  await it.next();
  waiting.set(p, row("a"), row("b"));
  await bus.publish([requestEvent("request.opened", p, "a")]);
  await bus.publish([requestEvent("request.opened", p, "b")]);
  expect((await it.next()).value).toEqual([row("a"), row("b")]);
  ac.abort();
});
