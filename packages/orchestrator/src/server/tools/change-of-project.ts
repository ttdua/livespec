import {
  domainError,
  err,
  ok,
  type ChangeId,
  type DomainError,
  type ProjectId,
  type Result,
} from "@livespec/contracts";
import type { Change } from "@livespec/changes";
import type { OrchestratorDeps } from "../deps.ts";

/** The change when it belongs to the project, else `change-not-found`. */
export async function changeOfProject(
  deps: OrchestratorDeps,
  projectId: ProjectId,
  changeId: ChangeId | undefined,
): Promise<Result<Change, DomainError<"change-not-found">>> {
  const change = changeId === undefined ? undefined : await deps.changes.get(changeId);
  if (change === undefined || change.projectId !== projectId) {
    return err(domainError("change-not-found", "target is not a change of this project"));
  }
  return ok(change);
}
