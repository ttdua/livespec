import type { ChangesService } from "@livespec/changes";
import { err, ok, parseId, type ProjectId, type Result } from "@livespec/contracts";
import type { ProjectService } from "@livespec/projects";
import type { BoardAction } from "../domain/types.ts";
import { boardProject } from "./board-guard.ts";

export type BoardActionDeps = {
  projects: Pick<ProjectService, "get">;
  changes: Pick<ChangesService, "get" | "start" | "pause">;
};

type Failure = { status: 404 | 409; message: string };

const notFound = (message: string) => err<Failure>({ status: 404, message });

/** Starts or pauses a change of the project; ids are checked first so a foreign change is a 404. */
export async function runBoardAction(
  deps: BoardActionDeps,
  raw: { projectId: string; changeId: string },
  action: BoardAction,
): Promise<Result<ProjectId, Failure>> {
  const projectId = await boardProject(raw.projectId, deps.projects);
  if (projectId === null) return notFound("Project not found");
  const changeId = parseId("change", raw.changeId);
  if (!changeId.ok) return notFound("Change not found");
  const found = await deps.changes.get(changeId.value);
  if (!found.ok || found.value.projectId !== projectId) return notFound("Change not found");
  const done =
    action === "start"
      ? await deps.changes.start(changeId.value, "user")
      : await deps.changes.pause(changeId.value, "user");
  if (!done.ok) return err({ status: 409, message: done.error.message });
  return ok(projectId);
}
