import type { ChangeId, ProjectId, SessionId, SessionRole, ShapingId } from "@livespec/contracts";

export type SessionSubject =
  | { readonly kind: "shaping"; readonly id: ShapingId }
  | { readonly kind: "change"; readonly id: ChangeId };

export type SessionBinding = Readonly<{
  sessionId: SessionId;
  projectId: ProjectId;
  subject: SessionSubject;
  role: SessionRole;
  taskId: string;
}>;
