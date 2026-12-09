import type { RepoRef } from "@livespec/contracts";

/** `/repos/{owner}/{name}` with both segments encoded. */
export function repoPath(repo: RepoRef): string {
  return `/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}`;
}
