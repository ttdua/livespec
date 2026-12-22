import { domainError, err, ok } from "@livespec/contracts";
import type { ForgePort, RepoRef } from "@livespec/contracts";
import type { ProjectForge } from "../../src/ports.ts";

export function fakeProjectForge(
  map: Readonly<Record<string, { forge: ForgePort; repo: RepoRef }>>,
): ProjectForge {
  return {
    async forProject(projectId) {
      const found = Object.hasOwn(map, projectId) ? map[projectId] : undefined;
      return found === undefined ? err(domainError("not-found", "project not found")) : ok(found);
    },
  };
}
