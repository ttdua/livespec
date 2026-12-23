import type { Async, DomainError, ProjectId } from "@livespec/contracts";
import type { ProjectService } from "@livespec/projects";
import type { ProjectSettingsView } from "./project-settings.service.ts";

/** `gone`: the project no longer exists. `refused`: work holds it; `view` is the page read again. */
export type DeleteProjectOutcome =
  | Readonly<{ kind: "gone" }>
  | Readonly<{ kind: "refused"; error: DomainError<"project-held">; view: ProjectSettingsView }>;

/** Removes a project and says what the delete form shows next. */
export async function deleteProjectOutcome(
  deps: {
    projects: Pick<ProjectService, "remove">;
    view: () => Async<ProjectSettingsView, "project-not-found">;
  },
  id: ProjectId,
): Promise<DeleteProjectOutcome> {
  const result = await deps.projects.remove(id);
  if (result.ok || result.error.code === "project-not-found") return { kind: "gone" };
  const view = await deps.view();
  if (!view.ok) return { kind: "gone" };
  return { kind: "refused", error: { ...result.error, code: result.error.code }, view: view.value };
}
