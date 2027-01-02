import {
  domainError,
  err,
  type Async,
  type DomainError,
  type ForgePort,
  type ProjectId,
  type RepoRef,
  type Result,
  type SessionId,
  type SessionRole,
} from "@livespec/contracts";
import type { Reference } from "@livespec/references";
import type { SessionBinding } from "./domain/binding.ts";
import type { CallOutcome } from "./services/execute.ts";
import type { ShapingStateView } from "./shaping-ports.ts";

export type AuditRecord = Readonly<{
  sessionId: SessionId;
  projectId: ProjectId;
  role: SessionRole;
  tool: string;
  outcome: CallOutcome;
  errorCode?: string;
  durationMs: number;
  calledAt: Date;
}>;

export interface AuditLog {
  record(r: AuditRecord): Promise<void>;
}

/** An open request of a subject. */
export type OpenRequestStatus = Readonly<{
  id: string;
  kind: string;
  title: string;
  /** Set while the request waits for the agent to revise it. */
  awaitingRevision?: true;
  /** What the user asked for in the last round closed with Request changes. */
  requestedChanges?: {
    notes: string;
    comments: readonly { target: string; text: string; label?: string }[];
  };
}>;

export type ChangeStatusDetail = Readonly<{
  /** Set while the change is started. */
  iteration?: number;
  paused: boolean;
  /** The gate of the current phase; absent unless the change is started. */
  gate?: {
    required: boolean;
    state: "none" | "waiting" | "awaiting-revision" | "approved";
    requestId?: string;
    /** In a plan phase, why the plan needs the user. */
    reasons?: readonly string[];
  };
  /** Reference texts of the drafts that exist. */
  drafts: readonly string[];
}>;

export type ShapingStatusDetail = Readonly<{
  stage: ShapingStateView["stage"];
  inReview: boolean;
  findings: readonly { claim: string; status: string }[];
  surveys: readonly { reference: string; task: string; state: string }[];
}>;

export type SubjectStatus = Readonly<{
  subject: { kind: "shaping" | "change" | "project"; id: string; title: string };
  phase: string;
  status: string;
  openRequests: readonly OpenRequestStatus[];
  units: readonly {
    id: string;
    title: string;
    status: string;
    issues?: readonly number[];
  }[];
  allowedActions: readonly string[];
  /** Set for a change. */
  change?: ChangeStatusDetail;
  /** Set for a Shaping. */
  shaping?: ShapingStatusDetail;
}>;

export interface StatusReader {
  read(binding: SessionBinding): Promise<Result<SubjectStatus, DomainError<string>>>;
}

export interface ProjectForge {
  forProject(
    projectId: ProjectId,
  ): Promise<Result<{ forge: ForgePort; repo: RepoRef }, DomainError<string>>>;
}

/** Stores an agent's message in a request's discussion thread. */
export type RequestReplies = {
  /** `request` is the id as the caller wrote it; `by` is the replying session. */
  reply(by: SessionId, request: string, text: string): Async<void, string>;
};

/** Structural: `ReferenceSearch` satisfies it without importing the server entry. */
export interface ReferenceReader {
  search(
    projectId: ProjectId,
    query: string,
    options?: { limit?: number },
  ): Promise<readonly unknown[]>;
  resolve(
    projectId: ProjectId,
    ref: Reference,
  ): Promise<{
    status: "current" | "changed" | "missing" | "unavailable";
    referencedVersion: number;
    item?: { updatedAt: Date } & Record<string, unknown>;
  }>;
}

const notAvailable = () => err(domainError("unavailable", "not available yet"));

export const unavailableStatusReader: StatusReader = { read: async () => notAvailable() };
export const unavailableProjectForge: ProjectForge = { forProject: async () => notAvailable() };
