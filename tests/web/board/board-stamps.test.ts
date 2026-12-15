import { expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { InMemoryEventBus } from "@livespec/contracts/fakes";
import { createBoardStamps } from "../../../apps/web/src/lib/features/board/server/board-stamps.ts";

const P = idOf("project", "p1");
const Q = idOf("project", "p2");

const shapingOpened = (bus: InMemoryEventBus, projectId: typeof P, n: number) =>
  bus.publish([
    {
      id: idOf("event", `e${n}`),
      type: "shaping.opened",
      occurredAt: new Date(0),
      projectId,
      payload: { shapingId: idOf("shaping", "s1") },
    },
  ]);

test("a board event bumps only the stamp of its project", async () => {
  const bus = new InMemoryEventBus();
  const stamps = createBoardStamps(bus);
  expect([stamps.stamp(P), stamps.stamp(Q)]).toEqual([0, 0]);
  await shapingOpened(bus, P, 1);
  await shapingOpened(bus, P, 2);
  expect([stamps.stamp(P), stamps.stamp(Q)]).toEqual([2, 0]);
});

test("a non-board event does not bump the stamp", async () => {
  const bus = new InMemoryEventBus();
  const stamps = createBoardStamps(bus);
  await bus.publish([
    {
      id: idOf("event", "e1"),
      type: "doc.locks-changed",
      occurredAt: new Date(0),
      projectId: P,
      payload: { changeId: idOf("change", "c1") },
    },
  ]);
  expect(stamps.stamp(P)).toBe(0);
});

test("dispose stops counting", async () => {
  const bus = new InMemoryEventBus();
  const stamps = createBoardStamps(bus);
  stamps.dispose();
  await shapingOpened(bus, P, 1);
  expect(stamps.stamp(P)).toBe(0);
});
