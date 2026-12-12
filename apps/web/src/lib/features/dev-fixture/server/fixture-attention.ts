import type { ProjectId } from "@livespec/contracts";
import type { AttentionSource } from "#lib/features/shell/server/attention.ts";

/** Dev attention source whose per-project counts the e2e tests set. */
export function createFixtureAttention(): {
  source: AttentionSource;
  set: (projectId: ProjectId, n: number) => void;
} {
  const counts = new Map<string, number>();
  return {
    source: { waitingCount: async (projectId) => counts.get(projectId) ?? 0 },
    set: (projectId, n) => void counts.set(projectId, n),
  };
}
