import { describe, expect, test } from "bun:test";
import { idOf } from "../../src/kernel/ids.ts";
import type { AppEvent } from "../../src/events/app-catalog.ts";
import type { DomainEvent } from "../../src/events/catalog.ts";
import { InMemoryEventBus } from "../events/fake.ts";
import type { EventBus } from "../../src/events/port.ts";
import type { LogFields, Logger } from "../../src/ports/logger/port.ts";
import { noopLogger } from "../../src/ports/logger/noop.ts";
import { publishAfterCommit } from "../../src/app/publish.ts";

type RecordedLog = { level: string; msg: string; fields?: LogFields };

function recordingLogger(): Logger & { logs: RecordedLog[] } {
  const logs: RecordedLog[] = [];
  const record = (level: string) => (msg: string, fields?: LogFields) => {
    logs.push({ level, msg, ...(fields !== undefined ? { fields } : {}) });
  };
  return {
    logs,
    debug: record("debug"),
    info: record("info"),
    warn: record("warn"),
    error: record("error"),
    child: () => noopLogger,
  };
}

const event: DomainEvent = {
  id: idOf("event", "e1"),
  type: "project.added",
  occurredAt: new Date("2026-01-01T00:00:00Z"),
  projectId: idOf("project", "p1"),
  payload: { repo: { host: "h", owner: "o", name: "n" } },
};

describe("publishAfterCommit", () => {
  test("a rejecting bus is logged as one warning and never thrown", async () => {
    const logger = recordingLogger();
    const failure = new Error("bus down");
    const bus: EventBus = {
      publish: () => Promise.reject(failure),
      subscribe: () => () => {},
    };
    await publishAfterCommit(bus, [event], logger);
    const warns = logger.logs.filter((l) => l.level === "warn");
    expect(warns).toHaveLength(1);
    expect(warns[0]?.msg).toBe("event publish failed");
    expect(warns[0]?.fields?.["eventIds"]).toEqual(["e1"]);
    expect(warns[0]?.fields?.["error"]).toBe(failure);
  });

  test("a failing handler is logged and never thrown", async () => {
    const logger = recordingLogger();
    const boom = new Error("boom");
    const bus = new InMemoryEventBus();
    bus.subscribe("*", () => {
      throw boom;
    });
    await publishAfterCommit(bus, [event], logger);
    const warns = logger.logs.filter((l) => l.level === "warn");
    expect(warns).toHaveLength(1);
    expect(warns[0]?.msg).toBe("event handler failed");
    expect(warns[0]?.fields?.["eventId"]).toBe("e1");
    expect(warns[0]?.fields?.["error"]).toBe(boom);
  });

  test("a clean publish logs nothing", async () => {
    const logger = recordingLogger();
    const bus = new InMemoryEventBus();
    bus.subscribe("*", () => {});
    await publishAfterCommit(bus, [event], logger);
    expect(bus.published).toHaveLength(1);
    expect(logger.logs).toEqual([]);
  });

  test("app events are published", async () => {
    const logger = recordingLogger();
    const bus = new InMemoryEventBus();
    const seen: string[] = [];
    bus.subscribe("pools.changed", (e) => {
      seen.push(e.id);
    });
    const app: AppEvent = {
      id: idOf("event", "a1"),
      type: "pools.changed",
      occurredAt: new Date(),
      payload: { scope: "worker" },
    };
    await publishAfterCommit(bus, [app], logger);
    expect(seen).toEqual(["a1"]);
    expect(logger.logs.filter((l) => l.level === "warn")).toEqual([]);
  });

  test("no events publish nothing", async () => {
    const logger = recordingLogger();
    let calls = 0;
    const bus: EventBus = {
      publish: () => {
        calls += 1;
        return Promise.resolve({ delivered: 0, failures: [] });
      },
      subscribe: () => () => {},
    };
    await publishAfterCommit(bus, [], logger);
    expect(calls).toBe(0);
    expect(logger.logs).toEqual([]);
  });
});
