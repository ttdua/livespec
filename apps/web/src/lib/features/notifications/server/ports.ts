import type { ProjectId, RequestId } from "@livespec/contracts";

/** A request that waits for the user's answer. */
export type WaitingRequest = Readonly<{
  id: RequestId;
}>;

export interface WaitingRequests {
  list(projectId: ProjectId): Promise<readonly WaitingRequest[]>;
}
