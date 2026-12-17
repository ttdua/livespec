import type { ChangeId, PhaseKind, ProjectId, SessionId } from "@livespec/contracts";

/** What the `ChangeFacts` port reports about a change. */
export type ChangeFact = {
  id: ChangeId;
  projectId: ProjectId;
  name: string;
  stage: "not-started" | "started" | "closed";
  closeOutcome?: "merged" | "abandoned";
  phase?: { id: string; kind: PhaseKind; iteration: number; checks: string[] };
  status: string;
  priority: string;
  mainSession?: SessionId;
};
