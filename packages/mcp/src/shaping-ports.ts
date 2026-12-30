import type {
  Async,
  DomainError,
  Priority,
  ProjectId,
  SessionId,
  ShapingId,
} from "@livespec/contracts";
import type { Reference } from "@livespec/references";
import type { RequestReplies } from "./ports.ts";

/** What the Shaping agent tools need to know about the bound Shaping. */
export type ShapingStateView = {
  stage: "queued" | "active" | "approved" | "declined";
  inReview: boolean;
};

export type ShapingStates = {
  read(id: ShapingId): Promise<ShapingStateView | undefined>;
};

export type FindingEvidenceInput =
  | { kind: "file"; path: string; line: number }
  | { kind: "command"; command: string; output: string }
  | { kind: "link"; url: string };

export type FindingInput = {
  claim: string;
  status: "confirmed" | "refuted" | "unclear";
  evidence: readonly FindingEvidenceInput[];
};

export type ProposedChangeInput = {
  base: string;
  intent: string;
  scope: string;
  outOfScope: string;
  affected: readonly string[];
  constraints: readonly string[];
  openQuestions: readonly string[];
  priority?: Priority;
  dependsOn: readonly ({ proposed: number } | { change: string })[];
  tags: readonly string[];
  covers: readonly number[];
};

export type AmendmentInput = { changeId: string; note: string; covers: readonly number[] };

/** The Shapings service's raw brief shape. */
export type BriefInput = {
  decisions: readonly string[];
  changes: readonly ProposedChangeInput[];
  amendments: readonly AmendmentInput[];
  noChangeReason?: string;
};

export type PortIssue = { path: string; message: string };

/**
 * A port refusal. `details` may hold `issues: readonly PortIssue[]`,
 * `missing: readonly string[]` or `references: readonly string[]`.
 */
export type PortError = DomainError<string>;

/** Shaping writes; every write acts as `agent`. */
export type ShapingWrites = {
  findingIssues(item: FindingInput): readonly PortIssue[];
  recordFindings(id: ShapingId, items: readonly FindingInput[]): Async<void, string>;
  submitBrief(
    id: ShapingId,
    brief: BriefInput,
  ): Async<{ round: number; requestId: string }, string>;
  recordProgress(id: ShapingId, text: string): Async<void, string>;
};

export type QuestionOptionInput = {
  id: string;
  label: string;
  consequence: string;
  recommended: boolean;
};

export type QuestionInput = {
  shapingId: ShapingId;
  projectId: ProjectId;
  asker: SessionId;
  ask: string;
  whyNow: string;
  options: readonly QuestionOptionInput[];
  evidence: readonly Reference[];
  onLater: string;
};

/** Opens a non-blocking `question` request about a Shaping (no idempotency key). */
export type ShapingQuestions = {
  ask(q: QuestionInput): Async<{ requestId: string }, string>;
};

export type ScoutStart = {
  caller: SessionId;
  projectId: ProjectId;
  shapingId: ShapingId;
  task: string;
};

/** Starting a scout also opens its survey; when that fails the scout is closed and no task is enqueued. */
export type ScoutSessions = {
  start(r: ScoutStart): Async<{ sessionId: SessionId }, string>;
};

export type MessageAcknowledgements = {
  acknowledgeNext(s: SessionId, line: string): Async<{ inputId: string }, string>;
};

export type ShapingAgentPorts = {
  states: ShapingStates;
  writes: ShapingWrites;
  questions: ShapingQuestions;
  scouts: ScoutSessions;
  acknowledgements: MessageAcknowledgements;
  replies: RequestReplies;
};
