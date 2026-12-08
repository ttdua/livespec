import type { ProjectId } from "@livespec/contracts";

/** How many requests wait for the user in a project. */
export interface AttentionSource {
  waitingCount(projectId: ProjectId): Promise<number>;
}

export const noAttention: AttentionSource = { waitingCount: async () => 0 };
