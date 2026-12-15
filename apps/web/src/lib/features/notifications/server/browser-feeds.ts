import type { ProjectId } from "@livespec/contracts";

/** Open newly-waiting feeds per project: while one is open the tab owns the notifications. */
export interface BrowserFeeds {
  /** Registers a feed; the returned release and `release(leaseId)` are idempotent together. */
  add(projectId: ProjectId, leaseId?: string): () => void;
  /** Releases the lease at once (the screen was left); unknown leases are ignored. */
  release(leaseId: string): void;
  active(projectId: ProjectId): boolean;
}

export function createBrowserFeeds(): BrowserFeeds {
  const counts = new Map<ProjectId, number>();
  const byLease = new Map<string, () => void>();
  return {
    add(projectId, leaseId) {
      counts.set(projectId, (counts.get(projectId) ?? 0) + 1);
      let released = false;
      const release = (): void => {
        if (released) return;
        released = true;
        if (leaseId !== undefined && byLease.get(leaseId) === release) byLease.delete(leaseId);
        const left = (counts.get(projectId) ?? 1) - 1;
        if (left <= 0) counts.delete(projectId);
        else counts.set(projectId, left);
      };
      if (leaseId !== undefined) {
        byLease.get(leaseId)?.();
        byLease.set(leaseId, release);
      }
      return release;
    },
    release: (leaseId) => byLease.get(leaseId)?.(),
    active: (projectId) => counts.has(projectId),
  };
}
