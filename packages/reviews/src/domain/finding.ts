import type {
  ChangeId,
  FindingId,
  RequestId,
  ReviewId,
  SessionId,
  ShapingId,
  UnitId,
} from "@livespec/contracts";

export type Severity = "critical" | "major" | "minor" | "nit";
export type FindingCategory = "defect" | "decision" | "out-of-scope" | "lowered-standards";

export type FindingLocation =
  | { kind: "file"; path: string; line?: number }
  | { kind: "reference"; ref: string; version?: number };

export type Route =
  | { kind: "question" }
  | { kind: "follow-up" }
  | { kind: "reopen-unit"; unitId: UnitId }
  | { kind: "fix-here" };

export type Verdict = {
  verdict: "confirmed" | "refuted" | "unclear";
  reason: string;
  sessionId: SessionId;
  at: string;
};

export type DispositionBase = { reason: string; by: "agent" | "user"; at: string };

export type Disposition = DispositionBase &
  (
    | { kind: "fixed"; evidence: { commit: string } | { ref: string; version: number } }
    | { kind: "rejected"; verification?: string }
    | { kind: "moved-to-change"; changeId: ChangeId }
    | { kind: "new-change"; changeId: ChangeId }
    | { kind: "needs-shaping"; shapingId: ShapingId }
  );

export type DecisionOption = "fix-here" | "new-change" | "shaping" | "skip";

export type FindingDecision = {
  n: number;
  requestId: RequestId;
  reason: string;
  changeName: string;
  shapingTitle: string;
  state: "pending" | { answered: DecisionOption; notes?: string } | "withdrawn";
};

export type NewFinding = {
  severity: Severity;
  category: FindingCategory;
  title: string;
  location: FindingLocation;
  evidence: string;
  fix: string;
};

export type Finding = NewFinding & {
  id: FindingId;
  roundId: ReviewId;
  changeId: ChangeId;
  route: Route;
  itemVersion: number;
  verdicts: Verdict[];
  rebuttals: { evidence: string; at: string }[];
  decisions: FindingDecision[];
  choice?: DecisionOption;
  disposition?: Disposition;
};
