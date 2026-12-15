import { parseId, type ProjectId } from "@livespec/contracts";
import type { ProjectService } from "@livespec/projects";

/** The project id when `raw` is well formed and the project exists; otherwise `null`. */
export async function boardProject(
  raw: string,
  projects: Pick<ProjectService, "get">,
): Promise<ProjectId | null> {
  const parsed = parseId("project", raw);
  if (!parsed.ok) return null;
  return (await projects.get(parsed.value)).ok ? parsed.value : null;
}
