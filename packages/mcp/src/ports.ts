import type { ProjectId, SessionId, SessionRole } from "@livespec/contracts";

export type CallOutcome = "ok" | "invalid" | "refused" | "unavailable" | "failed" | "error";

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
