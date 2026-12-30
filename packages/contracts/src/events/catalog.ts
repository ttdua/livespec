import type {
  ChangeId,
  DocId,
  EventId,
  InputId,
  ProjectId,
  RequestId,
  SessionId,
  ShapingId,
  UnitId,
  VerifyRunId,
} from "../kernel/ids.ts";
import type { ModelRef, RepoRef } from "../kernel/records.ts";
import type { CloneProgress } from "../ports/git/port.ts";
import type {
  Effort,
  ModelTier,
  PhaseKind,
  Priority,
  RequestKind,
  SessionRole,
} from "../kernel/values.ts";

type ChangeSubject = { readonly changeId: ChangeId };

export type InputStateChange = "delivered" | "read" | "acknowledged" | "transferred" | "requeued";

export type ShapingStepEvent =
  | "sources-added"
  | "related-issues-recorded"
  | "findings-recorded"
  | "brief-submitted"
  | "changes-requested"
  | "progress";

export type RoutedDecision = "reply" | "command" | "attach" | "shape";

export type EventPayloads = {
  "project.added": { readonly repo: RepoRef };
  "project.removed": { readonly repo: RepoRef };
  "shaping.opened": { readonly shapingId: ShapingId };
  "shaping.approved": { readonly shapingId: ShapingId; readonly changeIds: readonly ChangeId[] };
  "shaping.activated": { readonly shapingId: ShapingId };
  "shaping.declined": { readonly shapingId: ShapingId };
  "shaping.step-recorded": { readonly shapingId: ShapingId; readonly step: ShapingStepEvent };
  "change.created": {
    readonly changeId: ChangeId;
    readonly name: string;
    readonly shapingId?: ShapingId;
  };
  "change.started": ChangeSubject;
  "change.paused": ChangeSubject;
  "change.resumed": ChangeSubject;
  "change.interrupted": ChangeSubject;
  "change.phase-entered": {
    readonly changeId: ChangeId;
    readonly phaseId: string;
    readonly phaseKind: PhaseKind;
  };
  "change.abandoned": ChangeSubject;
  "change.merged": { readonly changeId: ChangeId; readonly sha: string };
  "change.priority-changed": { readonly changeId: ChangeId; readonly priority: Priority };
  "change.dependencies-changed": {
    readonly changeId: ChangeId;
    readonly dependsOn: readonly ChangeId[];
  };
  "change.phase-returned": {
    readonly changeId: ChangeId;
    readonly phaseId: string;
    readonly phaseKind: PhaseKind;
    readonly iteration: number;
    readonly reason: string;
  };
  "change.session-replaced": { readonly changeId: ChangeId; readonly sessionId: SessionId };
  "change.step-recorded": {
    readonly changeId: ChangeId;
    readonly step:
      | "context-amended"
      | "session-opened"
      | "dependency-wait"
      | "stuck-raised"
      | "document-written"
      | "progress";
  };
  "request.opened": {
    readonly requestId: RequestId;
    readonly kind: RequestKind;
    readonly changeId?: ChangeId;
    readonly shapingId?: ShapingId;
  };
  "request.answered": { readonly requestId: RequestId; readonly optionId: string };
  "request.revised": {
    readonly requestId: RequestId;
    readonly round: number;
    readonly revision: number;
  };
  "request.changes-requested": { readonly requestId: RequestId; readonly round: number };
  "request.withdrawn": { readonly requestId: RequestId };
  "verify.started": {
    readonly runId: VerifyRunId;
    readonly changeId: ChangeId;
    readonly unitId?: UnitId;
  };
  "verify.output": {
    readonly runId: VerifyRunId;
    readonly changeId: ChangeId;
    readonly tail: string;
  };
  "verify.finished": {
    readonly runId: VerifyRunId;
    readonly changeId: ChangeId;
    readonly unitId?: UnitId;
    readonly outcome: "green" | "red" | "cannot-run";
  };
  "input.queued": { readonly inputId: InputId; readonly sessionId: SessionId };
  "session.created": {
    readonly sessionId: SessionId;
    readonly role: SessionRole;
    readonly model: ModelRef;
    readonly effort: Effort;
  };
  "session.ended": {
    readonly sessionId: SessionId;
    readonly reason: "closed" | "exited" | "failed";
  };
  "pull-request.checks-changed": {
    readonly changeId: ChangeId;
    readonly number: number;
    readonly state: "none" | "pending" | "success" | "failure";
  };
  "doc.version-created": { readonly docId: DocId; readonly version: number };
  "project.settings-changed": { readonly version: number; readonly changed: readonly string[] };
  "review.finished": {
    readonly changeId: ChangeId;
    readonly unitId?: UnitId;
    readonly phaseKind: PhaseKind;
    readonly persona?: string;
    readonly round: number;
    readonly findings: number;
  };
  "unit.attempt-finished": {
    readonly changeId: ChangeId;
    readonly unitId: UnitId;
    readonly round: number;
    readonly outcome: "green" | "red";
  };
  "decider.decided": {
    readonly decision: "session" | "effort" | "build-mode" | "scoring";
    readonly entry: string;
    readonly failedEntries: readonly string[];
    readonly tier?: { readonly requested: ModelTier; readonly used: ModelTier };
  };
  "specs.exported": { readonly changeId: ChangeId; readonly sha: string };
  "input.state-changed": {
    readonly inputId: InputId;
    readonly sessionId: SessionId;
    readonly state: InputStateChange;
  };
  "message.routed": {
    readonly messageId: string;
    readonly decision: RoutedDecision;
    readonly changeId?: ChangeId;
  };
  "doc.delta-changed": { readonly changeId: ChangeId; readonly itemIds: readonly DocId[] };
  "doc.locks-changed": { readonly changeId: ChangeId };
  "project.clone-progress": {
    readonly repo: RepoRef;
    readonly phase: CloneProgress["phase"];
    readonly percent: number;
  };
  "project.clone-finished": {
    readonly repo: RepoRef;
    readonly outcome: "succeeded" | "failed" | "cancelled";
  };
  "session.activity": { readonly sessionId: SessionId; readonly version: number };
  "units.changed": { readonly changeId: ChangeId; readonly version: number };
  "chat.message-posted": { readonly messageId: string; readonly author: "user" | "orchestrator" };
  "reviews.changed": { readonly changeId: ChangeId; readonly version: number };
  "scouts.changed": { readonly surveyId: SessionId; readonly version: number };
  "session.state-changed": {
    readonly sessionId: SessionId;
    readonly state: "pending" | "starting" | "idle" | "running" | "resting" | "closed" | "failed";
  } & (ChangeSubject | { readonly shapingId: ShapingId });
  "forge-item.changed": {
    readonly kind: "issue" | "pull-request";
    readonly number: number;
    readonly version: number;
  };
  "shipment.changed": { readonly changeId: ChangeId; readonly version: number };
  "request.message-posted": { readonly requestId: RequestId; readonly author: "user" | "agent" };
};

export type EventType = keyof EventPayloads;

export type EventOf<T extends EventType> = {
  readonly id: EventId;
  readonly type: T;
  readonly occurredAt: Date;
  readonly projectId: ProjectId;
  readonly payload: EventPayloads[T];
};

export type DomainEvent = { [T in EventType]: EventOf<T> }[EventType];

const EVENT_TYPE_KEYS = {
  "project.added": true,
  "project.removed": true,
  "shaping.opened": true,
  "shaping.approved": true,
  "shaping.activated": true,
  "shaping.declined": true,
  "shaping.step-recorded": true,
  "change.created": true,
  "change.started": true,
  "change.paused": true,
  "change.resumed": true,
  "change.interrupted": true,
  "change.phase-entered": true,
  "change.abandoned": true,
  "change.merged": true,
  "change.priority-changed": true,
  "change.dependencies-changed": true,
  "change.phase-returned": true,
  "change.session-replaced": true,
  "change.step-recorded": true,
  "request.opened": true,
  "request.answered": true,
  "request.revised": true,
  "request.changes-requested": true,
  "request.withdrawn": true,
  "verify.started": true,
  "verify.output": true,
  "verify.finished": true,
  "input.queued": true,
  "session.created": true,
  "session.ended": true,
  "pull-request.checks-changed": true,
  "doc.version-created": true,
  "project.settings-changed": true,
  "review.finished": true,
  "unit.attempt-finished": true,
  "decider.decided": true,
  "specs.exported": true,
  "input.state-changed": true,
  "message.routed": true,
  "doc.delta-changed": true,
  "doc.locks-changed": true,
  "project.clone-progress": true,
  "project.clone-finished": true,
  "session.activity": true,
  "units.changed": true,
  "chat.message-posted": true,
  "reviews.changed": true,
  "scouts.changed": true,
  "session.state-changed": true,
  "forge-item.changed": true,
  "shipment.changed": true,
  "request.message-posted": true,
} as const satisfies Record<EventType, true>;

/** Every domain event type, in catalog order. */
export const EVENT_TYPES: readonly EventType[] = Object.keys(EVENT_TYPE_KEYS).filter(
  (k): k is EventType => k in EVENT_TYPE_KEYS,
);
