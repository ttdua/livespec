import { describe, expect, test } from "bun:test";
import {
  idOf,
  type DomainEvent,
  type EventOf,
  type EventPayloads,
  type EventType,
} from "@livespec/contracts";
import { P1 } from "../testing/testbed.ts";
import { reportRelay, routeEvent } from "../../src/server/event-routing.ts";

const C1 = idOf("change", "c1");
const S1 = idOf("shaping", "s1");

function event<T extends EventType>(type: T, payload: EventPayloads[T]): EventOf<T> {
  return { id: idOf("event", "e1"), type, occurredAt: new Date(0), projectId: P1, payload };
}

describe("routeEvent", () => {
  test("request.opened is a relay naming the request, its kind and its change", () => {
    const route = routeEvent(
      event("request.opened", {
        requestId: idOf("request", "rq1"),
        kind: "question",
        changeId: C1,
      }),
    );
    expect(route).toEqual({
      kind: "relay",
      relay: {
        requestId: "relay:e1",
        text: "Relay request-opened: change c1, request rq1 (question).",
        notice: {
          eventId: "e1",
          type: "request.opened",
          ids: { request: "rq1", requestKind: "question", change: "c1" },
        },
      },
      opened: { requestId: "rq1", kind: "question", changeId: C1 },
    });
  });

  test("change.merged and change.abandoned are relays keyed by event id", () => {
    const merged = routeEvent(event("change.merged", { changeId: C1, sha: "abc" }));
    const abandoned = routeEvent(event("change.abandoned", { changeId: C1 }));
    expect(merged).toMatchObject({
      kind: "relay",
      relay: { requestId: "relay:e1", text: "Relay change-merged: change c1." },
    });
    expect(abandoned).toMatchObject({
      kind: "relay",
      relay: { requestId: "relay:e1", text: "Relay change-abandoned: change c1." },
    });
  });

  test("notice events carry their ids", () => {
    const cases: [DomainEvent, Record<string, string>][] = [
      [event("change.started", { changeId: C1 }), { change: "c1" }],
      [event("change.paused", { changeId: C1 }), { change: "c1" }],
      [event("change.resumed", { changeId: C1 }), { change: "c1" }],
      [
        event("change.phase-entered", { changeId: C1, phaseId: "build", phaseKind: "build" }),
        { change: "c1", phase: "build", phaseKind: "build" },
      ],
      [event("shaping.opened", { shapingId: S1 }), { shaping: "s1" }],
      [
        event("shaping.approved", { shapingId: S1, changeIds: [C1] }),
        { shaping: "s1", changes: "c1" },
      ],
      [
        event("project.settings-changed", { version: 3, changed: ["model", "tier"] }),
        { version: "3", settings: "model,tier" },
      ],
    ];
    for (const [e, ids] of cases) {
      expect(routeEvent(e)).toEqual({
        kind: "notice",
        notice: { eventId: "e1", type: e.type, ids },
      });
    }
  });

  test("other events are ignored", () => {
    expect(routeEvent(event("change.interrupted", { changeId: C1 }))).toEqual({ kind: "ignore" });
    expect(
      routeEvent(event("chat.message-posted", { messageId: "msg-1", author: "user" })),
    ).toEqual({ kind: "ignore" });
    expect(routeEvent(event("shipment.changed", { changeId: C1, version: 2 }))).toEqual({
      kind: "ignore",
    });
  });
});

test("a report relay is keyed by project and report, without the summary", () => {
  const relay = reportRelay(P1, {
    reportId: "r1",
    changeId: C1,
    kind: "blocked",
    summary: "secret summary",
  });
  expect(relay).toEqual({
    requestId: "relay:p1:r1",
    text: "Relay report-blocked: change c1, report r1.",
    notice: { eventId: "r1", type: "report.blocked", ids: { change: "c1", report: "r1" } },
  });
  expect(JSON.stringify(relay)).not.toContain("secret");
});
