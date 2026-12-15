import {
  domainError,
  err,
  ok,
  type ChangeId,
  type DomainError,
  type ProjectId,
  type Result,
  type SessionId,
  type SessionRole,
  type ShapingId,
} from "@livespec/contracts";

export type SessionSubject =
  | { readonly kind: "shaping"; readonly id: ShapingId }
  | { readonly kind: "change"; readonly id: ChangeId }
  | { readonly kind: "project"; readonly id: ProjectId };

export type SessionBinding = Readonly<{
  sessionId: SessionId;
  projectId: ProjectId;
  subject: SessionSubject;
  role: SessionRole;
  taskId: string;
}>;

const TASK_ID_MAX = 200;

export function validateBinding(
  b: SessionBinding,
): Result<SessionBinding, DomainError<"invalid-binding">> {
  if (b.role === "orchestrator") {
    return err(domainError("invalid-binding", "role orchestrator has no session token"));
  }
  if (b.subject.kind === "project") {
    return err(domainError("invalid-binding", "a project subject has no session token"));
  }
  if (b.taskId.length < 1 || b.taskId.length > TASK_ID_MAX) {
    return err(domainError("invalid-binding", "task id must be 1 to 200 characters"));
  }
  return ok(b);
}
