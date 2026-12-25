import { expect, test } from "bun:test";
import { EVENT_TYPES, idOf, type ProjectId } from "@livespec/contracts";
import { InMemoryEventBus } from "@livespec/contracts/fakes";
import { createBoardStamps } from "../../../apps/web/src/lib/features/board/server/board-stamps.ts";
import {
  BOARD_EVENTS,
  boardTokens,
} from "../../../apps/web/src/lib/features/board/server/board-tokens.ts";

const P = idOf("project", "p1");
const OTHER = idOf("project", "other");
const tick = () => new Promise((r) => setTimeout(r, 5));

function setup() {
  const bus = new InMemoryEventBus();
  const stamps = createBoardStamps(bus, "e");
  const reads = { n: 0 };
  const service = {
    version: async (p: ProjectId) => {
      reads.n++;
      return stamps.stamp(p);
    },
  };
  return { bus, reads, service, stamps };
}

const publish = (bus: InMemoryEventBus, projectId: ProjectId) =>
  bus.publish([
    {
      id: idOf("event", "e1"),
      type: "shaping.opened",
      occurredAt: new Date(0),
      projectId,
      payload: { shapingId: idOf("shaping", "s1") },
    },
  ]);

test("the first token is the current stamp", async () => {
  const s = setup();
  const abort = new AbortController();
  const stream = boardTokens(s.service, s.bus, P, abort.signal);
  expect((await stream.next()).value).toBe("e.0");
  abort.abort();
});

test("a shaping.opened of the project yields the next stamp, already counted", async () => {
  const s = setup();
  const abort = new AbortController();
  const stream = boardTokens(s.service, s.bus, P, abort.signal);
  await stream.next();
  await publish(s.bus, P);
  expect((await stream.next()).value).toBe("e.1");
  abort.abort();
});

test("Board live stream / Other project ignored", async () => {
  const s = setup();
  const abort = new AbortController();
  const stream = boardTokens(s.service, s.bus, P, abort.signal);
  await stream.next();
  await publish(s.bus, OTHER);
  await tick();
  expect(s.reads.n).toBe(1);
  abort.abort();
});

test("Board live stream / Disconnect releases the subscription", async () => {
  const s = setup();
  const abort = new AbortController();
  const stream = boardTokens(s.service, s.bus, P, abort.signal);
  await stream.next();
  const pending = stream.next();
  abort.abort();
  expect((await pending).done).toBe(true);
  await publish(s.bus, P);
  await tick();
  expect(s.reads.n).toBe(1);
});

test("BOARD_EVENTS lists every change, shaping and request type plus the extras, no docs", () => {
  const prefixed = EVENT_TYPES.filter((t) => /^(change|shaping|request)\./.test(t));
  expect(prefixed.length).toBeGreaterThan(10);
  for (const t of prefixed) expect(BOARD_EVENTS).toContain(t);
  for (const t of [
    "request.opened",
    "session.created",
    "session.ended",
    "pull-request.checks-changed",
    "verify.finished",
    "unit.attempt-finished",
    "shipment.changed",
  ] as const)
    expect(BOARD_EVENTS).toContain(t);
  expect(BOARD_EVENTS.filter((t) => t.startsWith("doc."))).toEqual([]);
  expect(BOARD_EVENTS).toHaveLength(prefixed.length + 7);
});

test("a request.opened of the project yields a new token", async () => {
  const s = setup();
  const abort = new AbortController();
  const stream = boardTokens(s.service, s.bus, P, abort.signal);
  await stream.next();
  await s.bus.publish([
    {
      id: idOf("event", "e2"),
      type: "request.opened",
      occurredAt: new Date(0),
      projectId: P,
      payload: { requestId: idOf("request", "r1"), kind: "question" },
    },
  ]);
  expect((await stream.next()).value).toBe("e.1");
  abort.abort();
});

test("a message.routed of the project yields a new token", async () => {
  const s = setup();
  const abort = new AbortController();
  const stream = boardTokens(s.service, s.bus, P, abort.signal);
  await stream.next();
  await s.bus.publish([
    {
      id: idOf("event", "e3"),
      type: "message.routed",
      occurredAt: new Date(0),
      projectId: P,
      payload: { messageId: "msg-1", decision: "attach" },
    },
  ]);
  expect((await stream.next()).value).toBe("e.1");
  abort.abort();
});

test("a signal for another project yields no token", async () => {
  const s = setup();
  const abort = new AbortController();
  const stream = boardTokens(s.service, s.bus, P, abort.signal);
  expect((await stream.next()).value).toBe("e.0");
  const next = stream.next();
  await publish(s.bus, OTHER);
  await publish(s.bus, P);
  expect((await next).value).toBe("e.1");
  abort.abort();
});
