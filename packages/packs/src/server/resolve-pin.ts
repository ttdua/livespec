import { domainError, err, ok, type Async, type ProjectId } from "@livespec/contracts";
import type { PacksServiceDeps } from "./deps.ts";

export type PackPin = Readonly<{ packId: string; versionId: string; number: number }>;

export async function resolvePin(
  deps: PacksServiceDeps,
  projectId: ProjectId,
): Async<PackPin, "project-not-found" | "pack-not-installed"> {
  const packId = await deps.projects.workflowPackOf(projectId);
  if (packId === undefined) {
    return err(domainError("project-not-found", `project ${projectId} not found`, { projectId }));
  }
  const versions = await deps.repo.versions(packId);
  const current = versions[versions.length - 1];
  if (current === undefined) {
    return err(domainError("pack-not-installed", `pack ${packId} is not installed`, { packId }));
  }
  return ok({ packId, versionId: current.id, number: current.number });
}
