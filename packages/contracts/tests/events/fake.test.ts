import { describe, expect, test } from "bun:test";
import { idOf } from "../../src/kernel/ids.ts";
import { describeEventBusContract } from "../testing/event-bus.ts";
import type { EventBusSubject } from "../testing/event-bus.ts";
import { InMemoryEventBus } from "./fake.ts";

function subject(bus = new InMemoryEventBus()): EventBusSubject & { bus: InMemoryEventBus } {
  let n = 0;
  return {
    bus,
    appEvent: (type, payload) => {
      n += 1;
      return {
        id: idOf("event", `event-${n}`),
        type,
        occurredAt: new Date("2026-01-01T00:00:00Z"),
        payload,
      };
    },
    event: (type, payload) => {
      n += 1;
      return {
        id: idOf("event", `event-${n}`),
        type,
        occurredAt: new Date("2026-01-01T00:00:00Z"),
        projectId: idOf("project", "project-1"),
        payload,
      };
    },
  };
}

describeEventBusContract("InMemoryEventBus", () => subject());

describe("InMemoryEventBus", () => {
  const changeId = idOf("change", "change-1");

  test("records published events in order", async () => {
    const s = subject();
    const e1 = s.event("change.started", { changeId });
    const e2 = s.event("change.paused", { changeId });
    await s.bus.publish([e1]);
    await s.bus.publish([e2]);
    expect(s.bus.published).toEqual([e1, e2]);
  });

  test("records app events", async () => {
    const s = subject();
    const d = s.event("change.started", { changeId });
    const a = s.appEvent("pools.changed", { scope: "orchestrator" });
    await s.bus.publish([d, a]);
    expect(s.bus.published).toEqual([d, a]);
  });

  test("subscribe on the concrete class keeps precise handler types", () => {
    const projects: string[] = [];
    new InMemoryEventBus().subscribe("project.added", (e) => {
      projects.push(e.projectId);
    });
    expect(projects).toEqual([]);
  });

  test("same calls give same results", async () => {
    const run = async () => {
      const s = subject();
      const seen: string[] = [];
      s.bus.subscribe("*", (e) => {
        seen.push(e.id);
      });
      const report = await s.bus.publish([s.event("change.started", { changeId })]);
      return { seen, report };
    };
    expect(await run()).toEqual(await run());
  });
});
