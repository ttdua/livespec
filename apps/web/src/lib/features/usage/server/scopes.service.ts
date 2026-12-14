import { parseId } from "@livespec/contracts";
import type { ChangesService } from "@livespec/changes";
import type { ProjectService } from "@livespec/projects";
import type { UsageScopes } from "../domain.ts";

/** Filter options: projects as `owner/name`; the project's changes only when a valid project id is given. */
export async function usageScopes(
  projects: Pick<ProjectService, "list">,
  changes: Pick<ChangesService, "listChanges">,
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
