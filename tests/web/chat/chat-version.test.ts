import { expect, test } from "bun:test";
import { idOf, type EventType } from "@livespec/contracts";
import { InMemoryEventBus } from "@livespec/contracts/fakes";
import { createChatVersionCounters } from "../../../apps/web/src/lib/features/chat/server/chat-version.ts";

const P = idOf("project", "p1");
const Q = idOf("project", "p2");
let n = 0;

function publish(bus: InMemoryEventBus, type: EventType, projectId: typeof P) {
  n += 1;
  // oxlint-disable-next-line typescript/consistent-type-assertions, typescript/no-unsafe-type-assertion -- test fixture: payload content is irrelevant to the counters
  return bus.publish([
    { id: idOf("event", `e${n}`), type, occurredAt: new Date(0), projectId, payload: {} },
  ] as never);
}

test("latest moves on a message of the project", async () => {
  const bus = new InMemoryEventBus();
  const counters = createChatVersionCounters(bus);
  await publish(bus, "chat.message-posted", P);
  expect(counters.current(P)).toEqual({ latest: 1, routing: 0, items: 0, forge: 0 });
});

test("routing moves on message.routed", async () => {
  const bus = new InMemoryEventBus();
  const counters = createChatVersionCounters(bus);
  await publish(bus, "message.routed", P);
  expect(counters.current(P)).toEqual({ latest: 0, routing: 1, items: 0, forge: 0 });
});

test("items move on change, request, shaping and unit events", async () => {
  const bus = new InMemoryEventBus();
  const counters = createChatVersionCounters(bus);
  for (const type of [
    "change.started",
    "change.merged",
    "request.opened",
    "shaping.opened",
    "units.changed",
  ] as const) {
    await publish(bus, type, P);
  }
  expect(counters.current(P)).toEqual({ latest: 0, routing: 0, items: 5, forge: 0 });
});

test("forge-item.changed raises only forge", async () => {
  const bus = new InMemoryEventBus();
  const counters = createChatVersionCounters(bus);
  await publish(bus, "forge-item.changed", P);
  expect(counters.current(P)).toEqual({ latest: 0, routing: 0, items: 0, forge: 1 });
});

test("the live stream yields a change of forge", async () => {
  const bus = new InMemoryEventBus();
  const counters = createChatVersionCounters(bus);
  const abort = new AbortController();
  const stream = counters.watch(P, abort.signal);
  await stream.next();
  const next = stream.next();
  await publish(bus, "forge-item.changed", P);
  expect((await next).value).toEqual({ latest: 0, routing: 0, items: 0, forge: 1 });
  abort.abort();
});

test("other projects' events are ignored", async () => {
  const bus = new InMemoryEventBus();
  const counters = createChatVersionCounters(bus);
  await publish(bus, "chat.message-posted", Q);
  await publish(bus, "doc.locks-changed", P);
  expect(counters.current(P)).toEqual({ latest: 0, routing: 0, items: 0, forge: 0 });
  expect(counters.current(Q).latest).toBe(1);
});

test("Live stream yields versions and stops on disconnect", async () => {
  const bus = new InMemoryEventBus();
  const counters = createChatVersionCounters(bus);
  const abort = new AbortController();
  const stream = counters.watch(P, abort.signal);
  expect((await stream.next()).value).toEqual({ latest: 0, routing: 0, items: 0, forge: 0 });
  const next = stream.next();
  await publish(bus, "chat.message-posted", P);
  expect((await next).value).toEqual({ latest: 1, routing: 0, items: 0, forge: 0 });
  abort.abort();
  expect((await stream.next()).done).toBe(true);
  // The subscription is gone: a later event does not wake anything or throw.
  await publish(bus, "chat.message-posted", P);
});

test("dispose releases the counters' subscriptions", async () => {
  const bus = new InMemoryEventBus();
  const counters = createChatVersionCounters(bus);
  counters.dispose();
  await publish(bus, "chat.message-posted", P);
  expect(counters.current(P).latest).toBe(0);
});

test("items move on the shipping events behind a change's status line", async () => {
  const bus = new InMemoryEventBus();
  const counters = createChatVersionCounters(bus);
  await publish(bus, "shipment.changed", P);
  await publish(bus, "pull-request.checks-changed", P);
  expect(counters.current(P)).toEqual({ latest: 0, routing: 0, items: 2, forge: 0 });
});

test("the live stream yields a change of a shipment", async () => {
  const bus = new InMemoryEventBus();
  const counters = createChatVersionCounters(bus);
  const abort = new AbortController();
  const stream = counters.watch(P, abort.signal);
  await stream.next();
  const next = stream.next();
  await publish(bus, "shipment.changed", P);
  expect((await next).value).toEqual({ latest: 0, routing: 0, items: 1, forge: 0 });
  abort.abort();
});
