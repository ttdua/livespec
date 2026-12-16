import { domainError, err, ok, type ForgeErrorCode } from "@livespec/contracts";
import type { ForgeConnections } from "@livespec/forge";
import type { ProjectForge } from "@livespec/mcp";
import type { ProjectService } from "@livespec/projects";
import { connectionServes } from "./connection-serves.ts";
import { forgeOf, type ForgeFactories } from "./forge-of.ts";

export type ProjectForgeDeps = {
  projects: Pick<ProjectService, "get">;
  connections: Pick<ForgeConnections, "get">;
  factories: ForgeFactories;
};

/** Resolves a project's forge client and repository from its connection setting, at every call. */
export function createProjectForge(d: ProjectForgeDeps): ProjectForge {
  return {
    async forProject(id) {
      const project = await d.projects.get(id);
      if (!project.ok) return err(domainError("not-found", `project ${id} not found`));
      const { repo } = project.value;
      const ref = project.value.settings.value.connection;
      const connection = await d.connections.get(ref);
      if (!connection.ok) {
        return err(
          domainError<ForgeErrorCode>(
            "unavailable",
            `the project's connection ${ref} is not connected`,
          ),
        );
      }
      const c = connection.value;
      if (!connectionServes(repo, c)) {
        return err(
          domainError<ForgeErrorCode>(
            "unavailable",
            `connection ${ref} serves ${c.forge}:${c.host}, not the project's ${repo.forge}:${repo.host}`,
          ),
        );
      }
      const forge = forgeOf(d.factories, c);
      if (!forge.ok) return err(forge.error);
      return ok({
        forge: forge.value,
        repo: { host: repo.host, owner: repo.owner, name: repo.name },
      });
    },
  };
}
