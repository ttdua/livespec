import { describe, expect, test } from "bun:test";
import { idOf } from "../../src/kernel/ids.ts";
import type { EventBus } from "../../src/events/port.ts";
import { describeEventBusContract } from "../testing/event-bus.ts";
import type { EventBusSubject } from "../testing/event-bus.ts";
import { createEventBus } from "../../src/system/event-bus.ts";

function subject(bus: EventBus = createEventBus()): EventBusSubject {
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

describeEventBusContract("createEventBus", () => subject(createEventBus()));

describe("createEventBus", () => {
  test("does not retain published events", () => {
    expect("published" in createEventBus()).toBe(false);
  });
});
