import { describe, expect, test } from "bun:test";
import { idOf } from "../../src/kernel/ids.ts";
import type { Priority } from "../../src/kernel/values.ts";
import { EVENT_TYPES } from "../../src/events/catalog.ts";
import type { DomainEvent, EventOf, EventPayloads, EventType } from "../../src/events/catalog.ts";

const changeId = idOf("change", "change-1");
const shapingId = idOf("shaping", "shaping-1");
const model = { agentId: idOf("agent", "agent-1"), modelId: "m" };

const samples: { [T in EventType]: EventPayloads[T] } = {
  "project.added": { repo: { host: "h", owner: "o", name: "n" } },
  "project.removed": { repo: { host: "h", owner: "o", name: "n" } },
  "shaping.opened": { shapingId },
  "shaping.approved": { shapingId, changeIds: [changeId] },
  "shaping.activated": { shapingId },
  "shaping.declined": { shapingId },
  "shaping.step-recorded": { shapingId, step: "findings-recorded" },
  "change.created": { changeId, name: "x", shapingId },
  "change.started": { changeId },
  "change.paused": { changeId },
  "change.resumed": { changeId },
  "change.interrupted": { changeId },
  "change.phase-entered": { changeId, phaseId: "p1", phaseKind: "build" },
  "change.abandoned": { changeId },
  "change.merged": { changeId, sha: "abc" },
  "change.priority-changed": { changeId, priority: "high" satisfies Priority },
  "change.dependencies-changed": { changeId, dependsOn: [changeId] },
  "change.phase-returned": {
    changeId,
    phaseId: "p1",
    phaseKind: "build",
    iteration: 2,
    reason: "rework",
  },
  "change.session-replaced": { changeId, sessionId: idOf("session", "session-2") },
  "change.step-recorded": { changeId, step: "dependency-wait" },
  "request.opened": { requestId: idOf("request", "request-1"), kind: "question" },
  "request.answered": { requestId: idOf("request", "request-1"), optionId: "o1" },
  "request.revised": { requestId: idOf("request", "request-1"), round: 2, revision: 3 },
  "request.changes-requested": { requestId: idOf("request", "request-1"), round: 2 },
  "request.withdrawn": { requestId: idOf("request", "request-1") },
  "verify.started": { runId: idOf("verify-run", "run-1"), changeId },
  "verify.output": { runId: idOf("verify-run", "run-1"), changeId, tail: "out" },
  "verify.finished": { runId: idOf("verify-run", "run-1"), changeId, outcome: "green" },
  "input.queued": { inputId: idOf("input", "input-1"), sessionId: idOf("session", "session-1") },
  "session.created": {
    sessionId: idOf("session", "session-1"),
    role: "main",
    model,
    effort: "high",
  },
  "session.ended": { sessionId: idOf("session", "session-1"), reason: "closed" },
  "pull-request.checks-changed": { changeId, number: 1, state: "success" },
  "doc.version-created": { docId: idOf("doc", "doc-1"), version: 1 },
  "project.settings-changed": { version: 2, changed: ["mode"] },
  "review.finished": {
    changeId,
    unitId: idOf("unit", "unit-1"),
    phaseKind: "build",
    round: 1,
    findings: 0,
  },
  "unit.attempt-finished": {
    changeId,
    unitId: idOf("unit", "unit-1"),
    round: 1,
    outcome: "green",
  },
  "decider.decided": {
    decision: "session",
    entry: "jev",
    failedEntries: [],
  },
  "specs.exported": { changeId, sha: "abc" },
  "input.state-changed": {
    inputId: idOf("input", "input-1"),
    sessionId: idOf("session", "session-2"),
    state: "transferred",
  },
  "message.routed": { messageId: "m-1", decision: "attach", changeId },
  "doc.delta-changed": { changeId, itemIds: [idOf("doc", "doc-1")] },
  "doc.locks-changed": { changeId },
  "session.activity": { sessionId: idOf("session", "session-1"), version: 3 },
  "units.changed": { changeId, version: 3 },
  "chat.message-posted": { messageId: "msg-1", author: "user" },
  "reviews.changed": { changeId, version: 1 },
  "scouts.changed": { surveyId: idOf("session", "s-9"), version: 2 },
  "forge-item.changed": { kind: "pull-request", number: 30, version: 2 },
  "shipment.changed": { changeId, version: 2 },
  "request.message-posted": { requestId: idOf("request", "request-1"), author: "agent" },
  "project.clone-progress": {
    repo: { host: "h", owner: "o", name: "n" },
    phase: "receiving",
    percent: 42,
  },
  "project.clone-finished": { repo: { host: "h", owner: "o", name: "n" }, outcome: "cancelled" },
  "session.state-changed": {
    sessionId: idOf("session", "session-1"),
    state: "running",
    changeId,
  },
};

function build<T extends EventType>(type: T): EventOf<T> {
  return {
    id: idOf("event", `event-${type}`),
    type,
    occurredAt: new Date("2026-01-01T00:00:00Z"),
    projectId: idOf("project", "project-1"),
    payload: samples[type],
  };
}

function assertNever(x: never): never {
  throw new Error(`unhandled ${String(x)}`);
}

// `switch-exhaustiveness-check` fails the lint gate when a type is added to the catalog and not handled here.
function describeType(e: DomainEvent): string {
  switch (e.type) {
    case "project.added":
    case "project.removed":
    case "shaping.opened":
    case "shaping.approved":
    case "shaping.activated":
    case "shaping.declined":
    case "shaping.step-recorded":
    case "change.created":
    case "change.started":
    case "change.paused":
    case "change.resumed":
    case "change.interrupted":
    case "change.phase-entered":
    case "change.abandoned":
    case "change.merged":
    case "change.priority-changed":
    case "change.dependencies-changed":
    case "change.phase-returned":
    case "change.session-replaced":
    case "change.step-recorded":
    case "request.opened":
    case "request.answered":
    case "request.revised":
    case "request.changes-requested":
    case "request.withdrawn":
    case "verify.started":
    case "verify.output":
    case "verify.finished":
    case "input.queued":
    case "session.created":
    case "session.ended":
    case "pull-request.checks-changed":
    case "doc.version-created":
    case "project.settings-changed":
    case "review.finished":
    case "unit.attempt-finished":
    case "decider.decided":
    case "specs.exported":
    case "input.state-changed":
    case "message.routed":
    case "doc.delta-changed":
    case "doc.locks-changed":
    case "project.clone-progress":
    case "project.clone-finished":
    case "session.activity":
    case "units.changed":
    case "chat.message-posted":
    case "reviews.changed":
    case "scouts.changed":
    case "session.state-changed":
    case "forge-item.changed":
    case "shipment.changed":
    case "request.message-posted":
      return e.type;
    default:
      return assertNever(e);
  }
}

describe("event catalog", () => {
  test("Catalog is closed and complete", () => {
    expect(EVENT_TYPES).toEqual([
      "project.added",
      "project.removed",
      "shaping.opened",
      "shaping.approved",
      "shaping.activated",
      "shaping.declined",
      "shaping.step-recorded",
      "change.created",
      "change.started",
      "change.paused",
      "change.resumed",
      "change.interrupted",
      "change.phase-entered",
      "change.abandoned",
      "change.merged",
      "change.priority-changed",
      "change.dependencies-changed",
      "change.phase-returned",
      "change.session-replaced",
      "change.step-recorded",
      "request.opened",
      "request.answered",
      "request.revised",
      "request.changes-requested",
      "request.withdrawn",
      "verify.started",
      "verify.output",
      "verify.finished",
      "input.queued",
      "session.created",
      "session.ended",
      "pull-request.checks-changed",
      "doc.version-created",
      "project.settings-changed",
      "review.finished",
      "unit.attempt-finished",
      "decider.decided",
      "specs.exported",
      "input.state-changed",
      "message.routed",
      "doc.delta-changed",
      "doc.locks-changed",
      "project.clone-progress",
      "project.clone-finished",
      "session.activity",
      "units.changed",
      "chat.message-posted",
      "reviews.changed",
      "scouts.changed",
      "session.state-changed",
      "forge-item.changed",
      "shipment.changed",
      "request.message-posted",
    ]);
    expect(new Set(EVENT_TYPES).size).toBe(53);
  });

  test("Shaping lifecycle events", () => {
    const envelope = {
      id: idOf("event", "event-shaping"),
      occurredAt: new Date("2026-01-01T00:00:00Z"),
      projectId: idOf("project", "project-1"),
    };
    const activated: DomainEvent = {
      ...envelope,
      type: "shaping.activated",
      payload: { shapingId },
    };
    const declined: DomainEvent = {
      ...envelope,
      type: "shaping.declined",
      payload: { shapingId },
    };
    const step: DomainEvent = {
      ...envelope,
      type: "shaping.step-recorded",
      payload: { shapingId, step: "findings-recorded" },
    };
    expect(activated.payload.shapingId).toBe(shapingId);
    expect(declined.payload.shapingId).toBe(shapingId);
    expect(step.payload.step).toBe("findings-recorded");
    expect(EVENT_TYPES).toContain("shaping.step-recorded");
  });

  test("Request round events", () => {
    const requestId = idOf("request", "request-1");
    const envelope = {
      id: idOf("event", "event-request"),
      occurredAt: new Date("2026-01-01T00:00:00Z"),
      projectId: idOf("project", "project-1"),
    };
    const revised: DomainEvent = {
      ...envelope,
      type: "request.revised",
      payload: { requestId, round: 2, revision: 3 },
    };
    const changesRequested: DomainEvent = {
      ...envelope,
      type: "request.changes-requested",
      payload: { requestId, round: 2 },
    };
    const withdrawn: DomainEvent = {
      ...envelope,
      type: "request.withdrawn",
      payload: { requestId },
    };
    expect(revised.payload).toEqual({ requestId, round: 2, revision: 3 });
    expect(changesRequested.payload).toEqual({ requestId, round: 2 });
    expect(withdrawn.payload).toEqual({ requestId });
    expect(EVENT_TYPES).toContain("request.revised");
    expect(EVENT_TYPES).toContain("request.changes-requested");
    expect(EVENT_TYPES).toContain("request.withdrawn");
  });

  test("Change lifecycle events", () => {
    const envelope = {
      id: idOf("event", "event-change"),
      occurredAt: new Date("2026-01-01T00:00:00Z"),
      projectId: idOf("project", "project-1"),
    };
    const priority: DomainEvent = {
      ...envelope,
      type: "change.priority-changed",
      payload: { changeId, priority: "high" },
    };
    const deps: DomainEvent = {
      ...envelope,
      type: "change.dependencies-changed",
      payload: { changeId, dependsOn: [changeId] },
    };
    const returned: DomainEvent = {
      ...envelope,
      type: "change.phase-returned",
      payload: { changeId, phaseId: "p1", phaseKind: "build", iteration: 2, reason: "rework" },
    };
    const replaced: DomainEvent = {
      ...envelope,
      type: "change.session-replaced",
      payload: { changeId, sessionId: idOf("session", "session-2") },
    };
    const step: DomainEvent = {
      ...envelope,
      type: "change.step-recorded",
      payload: { changeId, step: "stuck-raised" },
    };
    expect(priority.payload.priority).toBe("high");
    expect(deps.payload.dependsOn).toEqual([changeId]);
    expect(returned.payload.iteration).toBe(2);
    expect(replaced.payload.sessionId).toBe(idOf("session", "session-2"));
    expect(step.payload.step).toBe("stuck-raised");
    const agentSteps: DomainEvent[] = (["document-written", "progress"] as const).map((kind) => ({
      ...envelope,
      type: "change.step-recorded",
      payload: { changeId, step: kind },
    }));
    expect(agentSteps).toHaveLength(2);
    expect(EVENT_TYPES).toContain("change.step-recorded");
  });

  test("Input and routing events", () => {
    const envelope = {
      id: idOf("event", "event-input"),
      occurredAt: new Date("2026-01-01T00:00:00Z"),
      projectId: idOf("project", "project-1"),
    };
    const transfer: DomainEvent = {
      ...envelope,
      type: "input.state-changed",
      payload: {
        inputId: idOf("input", "input-1"),
        sessionId: idOf("session", "session-2"),
        state: "transferred",
      },
    };
    const attach: DomainEvent = {
      ...envelope,
      type: "message.routed",
      payload: { messageId: "m-1", decision: "attach", changeId },
    };
    const reply: DomainEvent = {
      ...envelope,
      type: "message.routed",
      payload: { messageId: "m-2", decision: "reply" },
    };
    const forward: DomainEvent = {
      ...envelope,
      type: "message.routed",
      // @ts-expect-error "forward" is not a RoutedDecision
      payload: { messageId: "m-3", decision: "forward" },
    };
    expect(forward.type).toBe("message.routed");

    expect(transfer.payload.state).toBe("transferred");
    expect(reply.payload.changeId).toBeUndefined();
    expect(attach.payload.changeId).toBe(changeId);
    const events: DomainEvent[] = [build("input.state-changed"), build("message.routed")];
    expect(events.map((e) => e.type)).toEqual(["input.state-changed", "message.routed"]);
  });

  test("Chat message event", () => {
    const e: DomainEvent = build("chat.message-posted");
    expect(e.type).toBe("chat.message-posted");
    expect(e.payload).toEqual({ messageId: "msg-1", author: "user" });
  });

  test("Session activity event", () => {
    const e: DomainEvent = build("session.activity");
    expect(e.type).toBe("session.activity");
    expect(e.payload).toEqual({ sessionId: idOf("session", "session-1"), version: 3 });
    const requeued: EventPayloads["input.state-changed"] = {
      inputId: idOf("input", "input-1"),
      sessionId: idOf("session", "session-1"),
      state: "requeued",
    };
    expect(requeued.state).toBe("requeued");
  });

  test("Docs live signals", () => {
    const envelope = {
      id: idOf("event", "event-docs"),
      occurredAt: new Date("2026-01-01T00:00:00Z"),
      projectId: idOf("project", "project-1"),
    };
    const delta: DomainEvent = {
      ...envelope,
      type: "doc.delta-changed",
      payload: { changeId, itemIds: [idOf("doc", "doc-1"), idOf("doc", "doc-2")] },
    };
    const locks: DomainEvent = {
      ...envelope,
      type: "doc.locks-changed",
      payload: { changeId },
    };
    expect(delta.payload.itemIds).toHaveLength(2);
    expect(locks.payload).toEqual({ changeId });
    expect(EVENT_TYPES).toContain("doc.delta-changed");
    expect(EVENT_TYPES).toContain("doc.locks-changed");
  });

  test("decider.decided carries an optional tier", () => {
    const withTier: EventPayloads["decider.decided"] = {
      decision: "session",
      entry: "jev",
      failedEntries: [],
      tier: { requested: "deep", used: "broad" },
    };
    expect(withTier.tier?.used).toBe("broad");
    expect(samples["decider.decided"].tier).toBeUndefined();
  });

  test("workflow outcome events", () => {
    const unitReview: EventPayloads["review.finished"] = samples["review.finished"];
    const changeReview: EventPayloads["review.finished"] = {
      changeId,
      phaseKind: "build",
      round: 1,
      findings: 2,
    };
    expect(unitReview.unitId).toBeDefined();
    expect(changeReview.unitId).toBeUndefined();
    const events: DomainEvent[] = [
      build("review.finished"),
      build("unit.attempt-finished"),
      build("decider.decided"),
    ];
    expect(events.map((e) => e.type)).toEqual([
      "review.finished",
      "unit.attempt-finished",
      "decider.decided",
    ]);
  });

  test("one payload sample per type builds an event of that type", () => {
    const events = EVENT_TYPES.map((t) => build(t));
    expect(new Set(events.map((e) => e.type))).toEqual(new Set(EVENT_TYPES));
  });

  test("Units changed event", () => {
    const e: DomainEvent = build("units.changed");
    expect(e.type).toBe("units.changed");
    const payload: EventPayloads["units.changed"] = { changeId, version: 3 };
    expect(payload).toEqual({ changeId, version: 3 });
    expect(EVENT_TYPES.at(-8)).toBe("units.changed");
    expect(EVENT_TYPES.at(-7)).toBe("chat.message-posted");
    expect(EVENT_TYPES.at(-6)).toBe("reviews.changed");
  });

  test("reviews.changed carries changeId and version", () => {
    const e: DomainEvent = build("reviews.changed");
    expect(e.type).toBe("reviews.changed");
    const payload: EventPayloads["reviews.changed"] = { changeId, version: 1 };
    expect(payload).toEqual({ changeId, version: 1 });
    expect(EVENT_TYPES).toContain("reviews.changed");
  });

  test("Scouts changed event", () => {
    const surveyId = idOf("session", "s-9");
    const e: DomainEvent = {
      ...build("scouts.changed"),
      payload: { surveyId, version: 2 },
    };
    expect(e.type).toBe("scouts.changed");
    expect(e.payload).toEqual({ surveyId, version: 2 });
    expect(EVENT_TYPES.at(-5)).toBe("scouts.changed");
  });

  test("Session state event", () => {
    const sessionId = idOf("session", "session-1");
    const ofChange: DomainEvent = build("session.state-changed");
    const ofShaping: DomainEvent = {
      ...build("session.state-changed"),
      payload: { sessionId, state: "idle", shapingId },
    };
    expect(ofChange.payload).toEqual({ sessionId, state: "running", changeId });
    expect(ofShaping.payload).toEqual({ sessionId, state: "idle", shapingId });
    const resting: EventPayloads["session.state-changed"] = {
      sessionId,
      state: "resting",
      changeId,
    };
    expect(resting.state).toBe("resting");
  });

  test("Forge item changed event", () => {
    const e: DomainEvent = build("forge-item.changed");
    expect(e.type).toBe("forge-item.changed");
    expect(e.payload).toEqual({ kind: "pull-request", number: 30, version: 2 });
    expect(EVENT_TYPES.at(-3)).toBe("forge-item.changed");
  });

  test("Shipment changed event", () => {
    const e: DomainEvent = build("shipment.changed");
    expect(e.type).toBe("shipment.changed");
    expect(e.payload).toEqual({ changeId, version: 2 });
    expect(EVENT_TYPES.at(-2)).toBe("shipment.changed");
  });

  test("Request message event", () => {
    const e: DomainEvent = build("request.message-posted");
    expect(e.type).toBe("request.message-posted");
    expect(e.payload).toEqual({ requestId: idOf("request", "request-1"), author: "agent" });
    expect(EVENT_TYPES.at(-1)).toBe("request.message-posted");
  });

  test("a head without checks has the check state none", () => {
    const e: DomainEvent = {
      ...build("pull-request.checks-changed"),
      payload: { changeId, number: 1, state: "none" },
    };
    expect(e.payload).toEqual({ changeId, number: 1, state: "none" });
  });

  test("session activity and requeued input payloads carry their fields", () => {
    const activity = build("session.activity");
    expect(activity.payload.sessionId).toBe(idOf("session", "session-1"));
    expect(activity.payload.version).toBe(3);
    const requeued: EventPayloads["input.state-changed"] = {
      inputId: idOf("input", "input-1"),
      sessionId: idOf("session", "session-2"),
      state: "requeued",
    };
    const event: DomainEvent = { ...build("input.state-changed"), payload: requeued };
    expect(event.payload).toEqual({
      inputId: idOf("input", "input-1"),
      sessionId: idOf("session", "session-2"),
      state: "requeued",
    });
  });

  test("switch handles listed types", () => {
    expect(describeType(build("change.started"))).toBe("change.started");
  });
});
