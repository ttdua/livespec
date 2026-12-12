import { describe, expect, test } from "bun:test";
import { idOf } from "../kernel/ids.ts";
import type { Priority } from "../kernel/values.ts";
import { EVENT_TYPES } from "./catalog.ts";
import type { DomainEvent, EventOf, EventPayloads, EventType } from "./catalog.ts";

const changeId = idOf("change", "change-1");
const shapingId = idOf("shaping", "shaping-1");
const model = { agentId: idOf("agent", "agent-1"), modelId: "m" };

const samples: { [T in EventType]: EventPayloads[T] } = {
  "project.added": { repo: { host: "h", owner: "o", name: "n" } },
  "shaping.opened": { shapingId },
  "shaping.approved": { shapingId, changeIds: [changeId] },
  "change.created": { changeId, name: "x", shapingId },
  "change.started": { changeId },
  "change.paused": { changeId },
  "change.resumed": { changeId },
  "change.interrupted": { changeId },
  "change.phase-entered": { changeId, phaseId: "p1", phaseKind: "build" },
  "change.abandoned": { changeId },
  "change.merged": { changeId, sha: "abc" },
  "change.priority-changed": { changeId, priority: "high" as Priority },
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
  "project.clone-progress": {
    repo: { host: "h", owner: "o", name: "n" },
    phase: "receiving",
    percent: 42,
  },
  "project.clone-finished": { repo: { host: "h", owner: "o", name: "n" }, outcome: "cancelled" },
};

const settingsPayload: EventPayloads["project.settings-changed"] = {
  version: 2,
  changed: ["mode"],
};
void settingsPayload;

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

// Handles every type except the doc.* types; the error below proves exhaustiveness is checked.
function describeType(e: DomainEvent): string {
  switch (e.type) {
    case "project.added":
    case "shaping.opened":
    case "shaping.approved":
    case "change.created":
    case "change.started":
    case "change.paused":
    case "change.resumed":
    case "change.interrupted":
    case "change.phase-entered":
    case "change.abandoned":
    case "change.merged":
    case "request.opened":
    case "request.answered":
    case "verify.started":
    case "verify.output":
    case "verify.finished":
    case "input.queued":
    case "session.created":
    case "session.ended":
    case "pull-request.checks-changed":
      return e.type;
    default:
      // @ts-expect-error "doc.version-created" is not handled
      return assertNever(e.type);
  }
}

describe("event catalog", () => {
  test("lists the 37 types in catalog order without duplicates", () => {
    expect(EVENT_TYPES).toEqual([
      "project.added",
      "shaping.opened",
      "shaping.approved",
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
    ]);
    expect(new Set(EVENT_TYPES).size).toBe(37);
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
    if (priority.type !== "change.priority-changed") throw new Error("expected priority");
    expect(priority.payload.priority).toBe("high");
    if (deps.type !== "change.dependencies-changed") throw new Error("expected deps");
    expect(deps.payload.dependsOn).toEqual([changeId]);
    if (returned.type !== "change.phase-returned") throw new Error("expected returned");
    expect(returned.payload.iteration).toBe(2);
    if (replaced.type !== "change.session-replaced") throw new Error("expected replaced");
    expect(replaced.payload.sessionId).toBe(idOf("session", "session-2"));
    if (step.type !== "change.step-recorded") throw new Error("expected step");
    expect(step.payload.step).toBe("stuck-raised");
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
    void forward;

    if (transfer.type !== "input.state-changed") throw new Error("expected input.state-changed");
    expect(transfer.payload.state).toBe("transferred");
    if (reply.type !== "message.routed") throw new Error("expected message.routed");
    expect(reply.payload.changeId).toBeUndefined();
    if (attach.type !== "message.routed") throw new Error("expected message.routed");
    expect(attach.payload.changeId).toBe(changeId);
    const events: DomainEvent[] = [build("input.state-changed"), build("message.routed")];
    expect(events.map((e) => e.type)).toEqual(["input.state-changed", "message.routed"]);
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
    if (delta.type !== "doc.delta-changed") throw new Error("expected doc.delta-changed");
    expect(delta.payload.itemIds).toHaveLength(2);
    expect(locks.payload).toEqual({ changeId });
    expect(EVENT_TYPES).toContain("doc.delta-changed");
    expect(EVENT_TYPES).toContain("doc.locks-changed");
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
    const keys = Object.keys(samples) as EventType[];
    const events: DomainEvent[] = keys.map((t) => build(t) as DomainEvent);
    expect(new Set(events.map((e) => e.type))).toEqual(new Set(EVENT_TYPES));
  });

  test("switch handles listed types", () => {
    expect(describeType(build("change.started"))).toBe("change.started");
  });
});
