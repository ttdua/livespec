import type { ProjectId } from "@livespec/contracts";

/** Open newly-waiting feeds per project: while one is open the tab owns the notifications. */
export interface BrowserFeeds {
  add(projectId: ProjectId): () => void;
  active(projectId: ProjectId): boolean;
}

export function createBrowserFeeds(): BrowserFeeds {
  const counts = new Map<ProjectId, number>();
  return {
    add(projectId) {
      counts.set(projectId, (counts.get(projectId) ?? 0) + 1);
      let released = false;
      return () => {
        if (released) return;
        released = true;
        const left = (counts.get(projectId) ?? 1) - 1;
        if (left <= 0) counts.delete(projectId);
        else counts.set(projectId, left);
      };
    },
    active: (projectId) => counts.has(projectId),
  };
}
