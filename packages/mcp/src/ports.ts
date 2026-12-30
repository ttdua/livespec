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

export type SubjectStatus = Readonly<{
  subject: { kind: "shaping" | "change" | "project"; id: string; title: string };
  phase: string;
  status: string;
  openRequests: readonly { id: string; kind: string; title: string }[];
  units: readonly {
    id: string;
    title: string;
    status: string;
    issues?: readonly number[];
  }[];
  allowedActions: readonly string[];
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
