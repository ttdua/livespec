import type { ProjectId } from "@livespec/contracts";
import type { AttentionSource } from "#lib/features/shell/server/attention.ts";

/** Dev attention count: the count the e2e tests set for a project, else that of `real`. */
export function createFixtureAttention(): {
  decorate: (real: AttentionSource) => AttentionSource;
  set: (projectId: ProjectId, n: number) => void;
} {
  const counts = new Map<string, number>();
  return {
    decorate: (real) => ({
      waitingCount: async (projectId) => counts.get(projectId) ?? real.waitingCount(projectId),
    }),
    set: (projectId, n) => void counts.set(projectId, n),
  };
}
