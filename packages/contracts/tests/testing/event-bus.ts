import { describe, expect, test } from "bun:test";
import type { AppEventOf, AppEventPayloads, AppEventType } from "../../src/events/app-catalog.ts";
import type { DomainEvent, EventOf, EventPayloads, EventType } from "../../src/events/catalog.ts";
import type { EventBus } from "../../src/events/port.ts";
import { idOf } from "../../src/kernel/ids.ts";

export type EventBusSubject = {
  bus: EventBus;
  event: <T extends EventType>(type: T, payload: EventPayloads[T]) => EventOf<T>;
  appEvent: <T extends AppEventType>(type: T, payload: AppEventPayloads[T]) => AppEventOf<T>;
};

/** Behaviour every `EventBus` must satisfy; run against each adapter and fake. */
export function describeEventBusContract(
  label: string,
  setup: () => EventBusSubject | Promise<EventBusSubject>,
) {
  describe(`EventBus contract: ${label}`, () => {
    const changeId = idOf("change", "change-1");

    test("delivery follows event then subscription order", async () => {
      const { bus, event } = await setup();
      const calls: string[] = [];
      const e1 = event("change.started", { changeId });
      const e2 = event("change.started", { changeId });
      bus.subscribe("change.started", (e) => {
        calls.push(`A:${e.id}`);
      });
      bus.subscribe("change.started", (e) => {
        calls.push(`B:${e.id}`);
      });
      const report = await bus.publish([e1, e2]);
      expect(calls).toEqual([`A:${e1.id}`, `B:${e1.id}`, `A:${e2.id}`, `B:${e2.id}`]);
      expect(report.delivered).toBe(4);
      expect(report.failures).toEqual([]);
    });

    test("type filter and wildcard", async () => {
      const { bus, event } = await setup();
      const typed: DomainEvent[] = [];
      const all: DomainEvent[] = [];
      bus.subscribe("change.started", (e) => {
        typed.push(e);
      });
      bus.subscribe("*", (e) => {
        all.push(e);
      });
      const paused = event("change.paused", { changeId });
      await bus.publish([paused]);
      expect(typed).toEqual([]);
      expect(all).toEqual([paused]);
    });

    test("app event reaches subscribers of its type only", async () => {
      const { bus, appEvent } = await setup();
      const pools: string[] = [];
      const forge: string[] = [];
      const all: string[] = [];
      bus.subscribe("pools.changed", (e) => {
        pools.push(e.id);
      });
      bus.subscribe("forge.connection-changed", (e) => {
        forge.push(e.id);
      });
      bus.subscribe("*", (e) => {
        all.push(e.id);
      });
      const e1 = appEvent("pools.changed", { scope: "worker" });
      await bus.publish([e1]);
      expect(pools).toEqual([e1.id]);
      expect(forge).toEqual([]);
      expect(all).toEqual([]);
    });

    test("wildcard does not receive app events", async () => {
      const { bus, event, appEvent } = await setup();
      const all: string[] = [];
      bus.subscribe("*", (e) => {
        all.push(e.id);
      });
      const c1 = event("change.started", { changeId });
      const a1 = appEvent("app.settings-changed", { version: 1, changed: ["x"] });
      await bus.publish([c1, a1]);
      expect(all).toEqual([c1.id]);
    });

    test("mixed events keep array order", async () => {
      const { bus, event, appEvent } = await setup();
      const seen: string[] = [];
      bus.subscribe("change.started", (e) => {
        seen.push(e.id);
      });
      bus.subscribe("app.settings-changed", (e) => {
        seen.push(e.id);
      });
      const c1 = event("change.started", { changeId });
      const a1 = appEvent("app.settings-changed", { version: 1, changed: [] });
      const c2 = event("change.started", { changeId });
      const report = await bus.publish([c1, a1, c2]);
      expect(seen).toEqual([c1.id, a1.id, c2.id]);
      expect(report.delivered).toBe(3);
    });

    test("failing app handler is isolated", async () => {
      const { bus, appEvent } = await setup();
      const calls: string[] = [];
      bus.subscribe("forge.connection-changed", () => {
        throw new Error("boom");
      });
      bus.subscribe("forge.connection-changed", (e) => {
        calls.push(e.id);
      });
      const e = appEvent("forge.connection-changed", { connectionKey: "k" });
      const report = await bus.publish([e]);
      expect(calls).toEqual([e.id]);
      expect(report.delivered).toBe(1);
      expect(report.failures[0]?.eventId).toBe(e.id);
    });

    test("unsubscribed handler receives nothing", async () => {
      const { bus, event } = await setup();
      const calls: string[] = [];
      const unsubscribe = bus.subscribe("change.started", () => {
        calls.push("called");
      });
      unsubscribe();
      await bus.publish([event("change.started", { changeId })]);
      expect(calls).toEqual([]);
    });

    test("failing handler is isolated", async () => {
      const { bus, event } = await setup();
      const calls: string[] = [];
      bus.subscribe("change.started", () => {
        throw new Error("boom");
      });
      bus.subscribe("change.started", (e) => {
        calls.push(e.id);
      });
      const e1 = event("change.started", { changeId });
      const report = await bus.publish([e1]);
      expect(calls).toEqual([e1.id]);
      expect(report.delivered).toBe(1);
      expect(report.failures).toHaveLength(1);
      expect(report.failures[0]?.eventId).toBe(e1.id);
    });

    test("rejecting handler is isolated", async () => {
      const { bus, event } = await setup();
      const calls: string[] = [];
      bus.subscribe("change.started", async () => {
        await Promise.resolve();
        throw new Error("boom");
      });
      bus.subscribe("change.started", (e) => {
        calls.push(e.id);
      });
      const e1 = event("change.started", { changeId });
      const e2 = event("change.started", { changeId });
      const report = await bus.publish([e1, e2]);
      expect(calls).toEqual([e1.id, e2.id]);
      expect(report.delivered).toBe(2);
      expect(report.failures.map((f) => f.eventId)).toEqual([e1.id, e2.id]);
    });

    test("async handler is awaited before the next", async () => {
      const { bus, event } = await setup();
      const calls: string[] = [];
      bus.subscribe("change.started", async (e) => {
        await Promise.resolve();
        calls.push(`A:${e.id}`);
      });
      bus.subscribe("change.started", (e) => {
        calls.push(`B:${e.id}`);
      });
      const e1 = event("change.started", { changeId });
      await bus.publish([e1]);
      expect(calls).toEqual([`A:${e1.id}`, `B:${e1.id}`]);
    });
  });
}
