import type { Connection } from "@livespec/forge";
import type { ProjectRepo } from "@livespec/projects";

/** True when the connection is an account on the repository's forge kind and host. */
export function connectionServes(
  repo: ProjectRepo,
  c: Pick<Connection, "forge" | "host">,
): boolean {
  return c.forge === repo.forge && c.host === repo.host;
}
