import { parseId } from "@livespec/contracts";
import type { ProjectService } from "@livespec/projects";

/** `{ id, name: "owner/name" }`, or `null` when `raw` is malformed or names no project. */
export async function projectSummary(
  projects: ProjectService,
  raw: string,
): Promise<{ id: string; name: string } | null> {
  const id = parseId("project", raw);
  if (!id.ok) return null;
  const found = await projects.get(id.value);
  if (!found.ok) return null;
  const { owner, name } = found.value.repo;
  return { id: raw, name: `${owner}/${name}` };
}
