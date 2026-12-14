import type { ProjectService } from "@livespec/projects";

export type ProjectRow = {
  readonly id: string;
  /** `<host>/<owner>/<name>`. */
  readonly repository: string;
  readonly connection: string;
  readonly clonePath: string;
};

/** The project list as the page shows it, in the order the service returns. */
export async function projectRows(projects: Pick<ProjectService, "list">): Promise<ProjectRow[]> {
  return (await projects.list()).map((p) => ({
    id: p.id,
    repository: `${p.repo.host}/${p.repo.owner}/${p.repo.name}`,
    connection: p.settings.value.connection,
    clonePath: p.clonePath,
  }));
}
