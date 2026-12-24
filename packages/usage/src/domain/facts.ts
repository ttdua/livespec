import type {
  ChangeId,
  EventId,
  PhaseKind,
  ProjectId,
  RequestId,
  RequestKind,
  UnitId,
} from "@livespec/contracts";

export const CHANGE_FACT_KINDS = ["created", "phase-entered", "merged", "abandoned"] as const;
export type ChangeFactKind = (typeof CHANGE_FACT_KINDS)[number];

export type ChangeFact = {
  eventId: EventId;
  projectId: ProjectId;
  changeId: ChangeId;
  kind: ChangeFactKind;
  phaseKind?: PhaseKind;
  at: Date;
};

export type RequestFact = {
  requestId: RequestId;
  projectId: ProjectId;
  changeId?: ChangeId;
  kind: RequestKind;
  openedAt: Date;
  /** When the waiting ended: answered, withdrawn, or a Shaping review with changes requested. */
  answeredAt?: Date;
};

export type ReviewFact = {
  eventId: EventId;
  projectId: ProjectId;
  changeId: ChangeId;
  unitId?: UnitId;
  phaseKind: PhaseKind;
  persona?: string;
  round: number;
  findings: number;
  at: Date;
};

export type AttemptFact = {
  eventId: EventId;
  projectId: ProjectId;
  changeId: ChangeId;
  unitId: UnitId;
  round: number;
  outcome: "green" | "red";
  at: Date;
};

export type DecisionFact = {
  eventId: EventId;
  projectId: ProjectId;
  decision: "session" | "effort" | "build-mode" | "scoring";
  entry: string;
  failedEntries: readonly string[];
  at: Date;
};

export type WorkflowFacts = {
  changes: readonly ChangeFact[];
  requests: readonly RequestFact[];
  reviews: readonly ReviewFact[];
  attempts: readonly AttemptFact[];
  decisions: readonly DecisionFact[];
};
