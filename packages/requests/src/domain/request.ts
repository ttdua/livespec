import type {
  ChangeId,
  DomainError,
  PhaseKind,
  ProjectId,
  RequestId,
  RequestKind,
  SessionId,
  ShapingId,
  UnitId,
} from "@livespec/contracts";
import { formatReference, type Reference } from "@livespec/references";

export type RequestSubject =
  | Readonly<{ kind: "change"; changeId: ChangeId; unitId?: UnitId }>
  | Readonly<{ kind: "shaping"; shapingId: ShapingId }>;

export type RequestOrigin = Readonly<{
  phaseId?: string;
  phaseKind?: PhaseKind;
  iteration?: number;
  unitId?: UnitId;
  attempt?: number;
  sessionId?: SessionId;
}>;

export type RequestOption = Readonly<{
  id: string;
  label: string;
  consequence: string;
  recommended: boolean;
  /** An answer that picks this option must carry non-empty notes. */
  requiresNotes?: boolean;
}>;

export type BriefingClaim = Readonly<{ text: string; evidence: readonly Reference[] }>;

export type RequestContent = Readonly<{
  ask: string;
  whyNow: string;
  evidence: readonly Reference[];
  options: readonly RequestOption[];
  ifNotAnswered: Readonly<{ blocking: boolean; onLater: string }>;
  briefing: readonly BriefingClaim[];
  allowOwnAnswer: boolean;
}>;

/** Evidence and claim references, each once, evidence first. */
export function distinctReferences(content: RequestContent): readonly Reference[] {
  const all = [...content.evidence, ...content.briefing.flatMap((c) => c.evidence)];
  return [...new Map(all.map((ref) => [formatReference(ref), ref])).values()];
}

/** `target` names what the comment is about; `label` is what a person reads for it. */
export type InlineComment = Readonly<{ target: string; text: string; label?: string }>;

export type AnswerRecord = Readonly<{
  optionId: string;
  ownAnswer?: string;
  notes: string;
  comments: readonly InlineComment[];
  at: Date;
  actor: "user";
}>;

export type RequestState =
  | Readonly<{ stage: "open"; awaitingRevision: boolean }>
  | Readonly<{ stage: "answered"; answer: AnswerRecord }>
  | Readonly<{ stage: "withdrawn"; reason: string; at: Date }>
  | Readonly<{ stage: "changes-requested"; at: Date }>;

export type RequestRound = Readonly<{
  round: number;
  content: RequestContent;
  outcome: "open" | "changes-requested" | "answered" | "withdrawn";
  notes?: string;
  comments?: readonly InlineComment[];
  at?: Date;
}>;

export type ThreadMessage = Readonly<{
  seq: number;
  author: "user" | "agent";
  text: string;
  at: Date;
}>;

export type Request = Readonly<{
  id: RequestId;
  projectId: ProjectId;
  kind: RequestKind;
  subject: RequestSubject;
  origin: RequestOrigin;
  asker?: SessionId;
  content: RequestContent;
  state: RequestState;
  round: number;
  revision: number;
  version: number;
  openedAt: Date;
}>;

export type RequestErrorCode =
  | "incomplete-request"
  | "invalid-subject"
  | "unresolved-evidence"
  | "evidence-unavailable"
  | "open-findings"
  | "gate-conditions-unmet"
  | "gate-already-open"
  | "gate-approved"
  | "request-not-found"
  | "request-closed"
  | "awaiting-revision"
  | "unknown-option"
  | "invalid-answer"
  | "stale"
  | "not-the-asker"
  | "no-asker"
  | "shaping-refused"
  | "owned-by-shaping";

export type RequestError = DomainError<RequestErrorCode>;

export type ReviewFinding = Readonly<{
  id: string;
  title: string;
  severity: string;
  disposition?: string;
  open: boolean;
}>;

export type FindingsReport = Readonly<{ ran: boolean; findings: readonly ReviewFinding[] }>;

export type EvidenceResolution = Readonly<{
  reference: Reference;
  status: "current" | "changed" | "missing";
  currentVersion?: number;
}>;

/** Gate kinds take no options from the caller; the application sets `approve`. */
export const GATE_KIND_LIST = [
  "shaping-review",
  "define-gate",
  "plan-gate",
  "ship-gate",
] as const satisfies readonly RequestKind[];
export const GATE_KINDS: ReadonlySet<RequestKind> = new Set<RequestKind>(GATE_KIND_LIST);
export const GATE_PHASE_KIND: Readonly<Partial<Record<RequestKind, PhaseKind>>> = {
  "define-gate": "specify",
  "plan-gate": "plan",
  "ship-gate": "ship",
};
export const isGateKind = (kind: RequestKind): boolean => GATE_KINDS.has(kind);

/** Where the gate of one change, phase and iteration stands; a withdrawn gate is `none`. */
export type GateState =
  | Readonly<{ state: "none" }>
  | Readonly<{ state: "waiting" | "awaiting-revision" | "approved"; requestId: RequestId }>;
