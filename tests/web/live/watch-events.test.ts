import { describe, expect, test } from "bun:test";
import { idOf, type BusEvent, type DomainEvent, type ProjectId } from "@livespec/contracts";
import { InMemoryEventBus } from "@livespec/contracts/fakes";
import { watchAppEvents, watchEvents } from "../../../apps/web/src/lib/server/live/watch-events.ts";

const p1 = idOf("project", "p1");
const p2 = idOf("project", "p2");
const opened = (projectId: ProjectId): DomainEvent => ({
  id: idOf("event", `e-${String(projectId)}`),
  type: "request.opened",
  occurredAt: new Date(0),
  projectId,
  payload: { requestId: idOf("request", "r1"), kind: "question" },
});

describe("watchEvents", () => {
  test("signals only for concerned events of subscribed types", async () => {
    const bus = new InMemoryEventBus();
    let signals = 0;
    watchEvents(bus, ["request.opened"], (e) => e.projectId === p1)(() => signals++);
    await bus.publish([opened(p2)]);
    expect(signals).toBe(0);
    await bus.publish([opened(p1)]);
    expect(signals).toBe(1);
  });

  test("no handler is left after unsubscribe", async () => {
    const bus = new InMemoryEventBus();
    const off = watchEvents(bus, ["request.opened", "request.answered"], () => true)(() => {});
    off();
    expect((await bus.publish([opened(p1)])).delivered).toBe(0);
  });
});

describe("watchAppEvents", () => {
  const changed = (connectionKey: string): BusEvent => ({
    id: idOf("event", `a-${connectionKey}`),
    type: "forge.connection-changed",
    occurredAt: new Date(0),
    payload: { connectionKey },
  });

  test("signals for concerned app events and stops after unsubscribe", async () => {
    const bus = new InMemoryEventBus();
    let signals = 0;
    const off = watchAppEvents(
      bus,
      ["forge.connection-changed"],
      (e) => e.payload.connectionKey !== "skip",
    )(() => signals++);
    await bus.publish([changed("skip")]);
    expect(signals).toBe(0);
    await bus.publish([changed("a")]);
    expect(signals).toBe(1);
    off();
    await bus.publish([changed("b")]);
    expect(signals).toBe(1);
  });

  test("watchEvents ignores app events", async () => {
    const bus = new InMemoryEventBus();
    let signals = 0;
    watchEvents(bus, ["request.opened"], () => true)(() => signals++);
    await bus.publish([changed("a")]);
    expect(signals).toBe(0);
  });
});
