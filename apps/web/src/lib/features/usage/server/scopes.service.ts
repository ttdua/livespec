import { parseId, type ProjectId } from "@livespec/contracts";
import type { UsageScopes } from "../domain.ts";

/** Filter options: projects as `owner/name`; the project's changes only when a valid project id is given. */
export type ScopeProjects = {
  list(): Promise<readonly { id: ProjectId; repo: { owner: string; name: string } }[]>;
};
export type ScopeChanges = {
  listChanges(projectId: ProjectId): Promise<readonly { id: string; name: string }[]>;
};

export async function usageScopes(
  projects: ScopeProjects,
  changes: ScopeChanges,
  projectId?: string,
): Promise<UsageScopes> {
  const listed = await projects.list();
  const id = projectId === undefined ? undefined : parseId("project", projectId);
  const rows = id?.ok === true ? await changes.listChanges(id.value) : [];
  return {
    projects: listed.map((p) => ({ id: p.id, name: `${p.repo.owner}/${p.repo.name}` })),
    changes: rows.map((c) => ({ id: c.id, name: c.name })),
  };
}
