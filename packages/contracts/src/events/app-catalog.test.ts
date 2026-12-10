import { describe, expect, test } from "bun:test";
import { idOf } from "../kernel/ids.ts";
import { EVENT_TYPES } from "./catalog.ts";
import type { DomainEvent, EventOf } from "./catalog.ts";
import { APP_EVENT_TYPES } from "./app-catalog.ts";
import type { AppEvent, AppEventOf, AppEventPayloads, AppEventType } from "./app-catalog.ts";

const changeId = idOf("change", "change-1");

const samples: { [T in AppEventType]: AppEventPayloads[T] } = {
  "app.settings-changed": { version: 2, changed: ["projectsRoot"] },
  "pools.changed": { scope: "worker", agentId: idOf("agent", "agent-1"), modelId: "m" },
  "forge.connection-changed": { connectionKey: "github:github.com:octo" },
  "usage.settings-changed": { changed: ["priceOverride", "retentionDays"] },
};

function buildApp<T extends AppEventType>(type: T): AppEventOf<T> {
  return {
    id: idOf("event", `event-${type}`),
    type,
    occurredAt: new Date("2026-01-01T00:00:00Z"),
    payload: samples[type],
  };
}

function assertNever(x: never): never {
  throw new Error(`unhandled ${String(x)}`);
}

// Handles "app.settings-changed"; the error below proves exhaustiveness is checked.
function describeAppType(e: AppEvent): string {
  switch (e.type) {
    case "app.settings-changed":
      return e.type;
    case "pools.changed":
      return e.type;
    case "usage.settings-changed":
      return e.type;
    default:
      // @ts-expect-error "forge.connection-changed" is not handled
      return assertNever(e.type);
  }
}

describe("app event catalog", () => {
  test("lists the 4 app types in catalog order without duplicates", () => {
    expect(APP_EVENT_TYPES).toEqual([
      "app.settings-changed",
      "pools.changed",
      "forge.connection-changed",
      "usage.settings-changed",
    ]);
    expect(new Set(APP_EVENT_TYPES).size).toBe(4);
    expect(APP_EVENT_TYPES.filter((t) => (EVENT_TYPES as readonly string[]).includes(t))).toEqual(
      [],
    );
  });

  test("app events carry no project", () => {
    const asApp: AppEvent = buildApp("app.settings-changed");
    expect("projectId" in asApp).toBe(false);
    // @ts-expect-error app events have no project
    void asApp.projectId;
  });

  test("project and app events are not interchangeable", () => {
    const appEvent: AppEvent = buildApp("forge.connection-changed");
    const domainEvent: DomainEvent = {
      id: idOf("event", "event-1"),
      type: "change.started",
      occurredAt: new Date("2026-01-01T00:00:00Z"),
      projectId: idOf("project", "project-1"),
      payload: { changeId },
    } satisfies EventOf<"change.started">;
    // @ts-expect-error an AppEvent is not a DomainEvent
    const d: DomainEvent = appEvent;
    // @ts-expect-error a DomainEvent is not an AppEvent
    const a: AppEvent = domainEvent;
    expect([d, a]).toHaveLength(2);
  });

  test("pools.changed optional fields may be omitted", () => {
    const orchestrator: AppEventPayloads["pools.changed"] = { scope: "orchestrator" };
    expect(orchestrator.agentId).toBeUndefined();
  });

  test("switch handles listed app types", () => {
    expect(describeAppType(buildApp("app.settings-changed"))).toBe("app.settings-changed");
  });
});
