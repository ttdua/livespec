import type {
  CapabilityTag,
  ChangeId,
  DomainError,
  Priority,
  ProjectId,
  RequestId,
  ShapingId,
} from "@livespec/contracts";

/** Optional text of one source version and the capability tags it suggests. */
type SourceExtras = Readonly<{ content?: string; tags?: readonly CapabilityTag[] }>;

export type ShapingSource =
  | (Readonly<{ kind: "issue"; number: number; version: string; title: string }> & SourceExtras)
  | (Readonly<{ kind: "message"; messageId: string; version: string }> & SourceExtras)
  | (Readonly<{ kind: "reference"; ref: string; version: string }> & SourceExtras);

export type RelatedIssue = Readonly<{
  number: number;
  title: string;
  state: "open" | "closed";
  reason: string;
}>;

export type Evidence =
  | Readonly<{ kind: "file"; path: string; line: number }>
  | Readonly<{ kind: "command"; command: string; output: string }>
  | Readonly<{ kind: "link"; url: string }>;

export const FINDING_STATUSES = ["confirmed", "refuted", "unclear"] as const;
export type FindingStatus = (typeof FINDING_STATUSES)[number];

export type Finding = Readonly<{
  seq: number;
  claim: string;
  status: FindingStatus;
  evidence: readonly Evidence[];
  round: number;
  recordedAt: Date;
}>;

export type ProposedChange = Readonly<{
  base: string;
  intent: string;
  scope: string;
  outOfScope: string;
  affected: readonly string[];
  constraints: readonly string[];
  openQuestions: readonly string[];
  priority: Priority;
  dependsOn: readonly ({ proposed: number } | { change: ChangeId })[];
  tags: readonly string[];
  covers: readonly number[];
}>;

export type Amendment = Readonly<{
  changeId: ChangeId;
  note: string;
  covers: readonly number[];
}>;

export type Brief = Readonly<{
  decisions: readonly string[];
  changes: readonly ProposedChange[];
  amendments: readonly Amendment[];
  noChangeReason?: string;
}>;

export type ShapingPin = Readonly<{ packId: string; versionId: string; number: number }>;

export type ShapingOutcome = Readonly<{
  created: readonly { id: ChangeId; name: string; index: number }[];
  amended: readonly { id: ChangeId; name: string }[];
  noChangeReason?: string;
}>;

export type ShapingStage =
  | Readonly<{ stage: "queued" }>
  | Readonly<{ stage: "active"; activatedAt: Date; review?: { requestId: RequestId } }>
  | Readonly<{ stage: "approved"; activatedAt: Date; closedAt: Date; outcome: ShapingOutcome }>
  | Readonly<{ stage: "declined"; activatedAt?: Date; closedAt: Date; reason: string }>;

export type Shaping = Readonly<{
  id: ShapingId;
  projectId: ProjectId;
  title: string;
  openedAt: Date;
  updatedAt: Date;
  pin: ShapingPin;
  round: number;
  brief?: Brief;
  state: ShapingStage;
  version: number;
}>;

export type ShapingStatus =
  "queued" | "investigating" | "discussing" | "waiting-for-you" | "approved" | "declined";

export type Actor = "user" | "agent" | "application";

export type ShapingStepKind =
  | "opened"
  | "activated"
  | "sources-added"
  | "related-issues-recorded"
  | "findings-recorded"
  | "brief-submitted"
  | "progress"
  | "changes-requested"
  | "approved"
  | "declined";

export type ShapingStep = Readonly<{
  shapingId: ShapingId;
  seq: number;
  kind: ShapingStepKind;
  at: Date;
  actor: Actor;
  round: number;
  detail?: string;
}>;

export type ShapingErrorCode =
  | "invalid-shaping"
  | "invalid-brief"
  | "shaping-not-found"
  | "shaping-queued"
  | "shaping-closed"
  | "brief-in-review"
  | "not-in-review"
  | "actor-not-allowed"
  | "review-unavailable"
  | "amend-not-allowed"
  | "names-changed"
  | "change-refused"
  | "project-not-found"
  | "pack-not-installed";

export type ShapingIssue = Readonly<{ path: string; message: string }>;

export type InvalidShaping = DomainError<"invalid-shaping"> & {
  readonly details: { readonly issues: readonly ShapingIssue[] };
};

export type InvalidBrief = DomainError<"invalid-brief"> & {
  readonly details: { readonly issues: readonly ShapingIssue[] };
};

export type OpenShaping = Readonly<{
  projectId: ProjectId;
  title: string;
  sources: readonly ShapingSource[];
  key?: string;
}>;
