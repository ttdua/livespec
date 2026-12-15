import { expect, test } from "bun:test";
import { idOf, type EventType, type ProjectId } from "@livespec/contracts";
import { InMemoryEventBus } from "@livespec/contracts/fakes";
import {
  BOARD_EVENTS,
  boardTokens,
} from "../../../apps/web/src/lib/features/board/server/board-tokens.ts";

const P = idOf("project", "p1");
const OTHER = idOf("project", "other");
const tick = () => new Promise((r) => setTimeout(r, 5));

function setup() {
  const bus = new InMemoryEventBus();
  const reads = { n: 0 };
  const service = {
    version: async () => {
      reads.n++;
      return `v${reads.n}`;
    },
  };
  return { bus, reads, service };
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

test("the first token is <version>#0", async () => {
  const s = setup();
  const abort = new AbortController();
  const stream = boardTokens(s.service, s.bus, P, abort.signal);
  expect((await stream.next()).value).toBe("v1#0");
  abort.abort();
});

test("a shaping.opened of the project yields #1", async () => {
  const s = setup();
  const abort = new AbortController();
  const stream = boardTokens(s.service, s.bus, P, abort.signal);
  await stream.next();
  await publish(s.bus, P);
  expect((await stream.next()).value).toBe("v2#1");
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

test("BOARD_EVENTS covers the board's sources", () => {
  const has = (t: EventType) => expect(BOARD_EVENTS).toContain(t);
  for (const t of [
    "change.started",
    "change.merged",
    "shaping.opened",
    "shaping.approved",
    "request.opened",
    "request.answered",
    "session.created",
    "session.ended",
    "pull-request.checks-changed",
    "verify.finished",
    "unit.attempt-finished",
  ] as const)
    has(t);
  expect(
    BOARD_EVENTS.every((t) => /^(change|shaping|request)\./.test(t) || !t.includes("doc.")),
  ).toBe(true);
});
