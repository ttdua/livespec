import { parseId, type ProjectId, type Result } from "@livespec/contracts";

/** What `projectSummary` reads of the project service. */
export type ProjectLookup = {
  get(id: ProjectId): Promise<Result<{ repo: { owner: string; name: string } }, unknown>>;
};

/** `{ id, name: "owner/name" }`, or `null` when `raw` is malformed or names no project. */
export async function projectSummary(
  projects: ProjectLookup,
  raw: string,
): Promise<{ id: string; name: string } | null> {
  const id = parseId("project", raw);
  if (!id.ok) return null;
  const found = await projects.get(id.value);
  if (!found.ok) return null;
  const { owner, name } = found.value.repo;
  return { id: raw, name: `${owner}/${name}` };
}
