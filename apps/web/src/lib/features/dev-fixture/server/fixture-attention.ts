import type { ProjectId } from "@livespec/contracts";
import type { WaitingRequests } from "#lib/features/notifications/server/ports.ts";
import type { AttentionSource } from "#lib/features/shell/server/attention.ts";

/**
 * Dev attention source: the count the e2e tests set for a project, else the number of seeded
 * waiting rows, so the badge and title follow the seeds.
 */
export function createFixtureAttention(waiting?: WaitingRequests): {
  source: AttentionSource;
  set: (projectId: ProjectId, n: number) => void;
} {
  const counts = new Map<string, number>();
  return {
    source: {
      waitingCount: async (projectId) =>
        counts.get(projectId) ?? (await waiting?.list(projectId))?.length ?? 0,
    },
    set: (projectId, n) => void counts.set(projectId, n),
  };
}
