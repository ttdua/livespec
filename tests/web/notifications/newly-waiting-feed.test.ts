import { beforeEach, expect, test } from "bun:test";
import { InMemoryEventBus } from "@livespec/contracts/fakes";
import { createBrowserFeeds } from "../../../apps/web/src/lib/features/notifications/server/browser-feeds.ts";
import { newlyWaitingStream } from "../../../apps/web/src/lib/features/notifications/server/newly-waiting-feed.ts";
import { FakeWaiting, p, q, requestEvent, row, tick, unrelatedEvents } from "./support.ts";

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
  const ids = ["b", "c", "d"];
  const rows = [row("a")];
  let last: readonly unknown[] = [];
  for (const id of ids) {
    rows.push(row(id));
    waiting.set(p, ...rows);
    const base = waiting.reads;
    await bus.publish([requestEvent("request.opened", p, id)]);
    last = (await it.next()).value ?? [];
    expect(waiting.reads - base).toBe(1);
  }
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
  waiting.set(p, row("extra"));
  const base = waiting.reads;
  for (const e of unrelatedEvents(p)) await bus.publish([e]);
  await tick();
  expect(yielded).toBe(false);
  expect(waiting.reads).toBe(base);
  // answered/withdrawn re-read but the extra row is gone, so the list stays empty
  waiting.set(p);
  await bus.publish([requestEvent("request.answered", p, "extra")]);
  await bus.publish([requestEvent("request.withdrawn", p, "extra")]);
  await tick();
  expect(yielded).toBe(false);
  ac.abort();
});

test("Aborted before the feed starts registers nothing", async () => {
  ac.abort();
  const it = stream();
  await it.next();
  await it.next();
  expect(feeds.active(p)).toBe(false);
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

test("Releasing the lease hands back while the stream stays open", async () => {
  const it = newlyWaitingStream({ waiting, bus, feeds }, p, ac.signal, "lease-1");
  await it.next();
  expect(feeds.active(p)).toBe(true);
  feeds.release("lease-1");
  expect(feeds.active(p)).toBe(false);
  ac.abort();
  await it.next();
  expect(feeds.active(p)).toBe(false);
});
