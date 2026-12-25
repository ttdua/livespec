import { deleteProject } from "../remote/project-settings.remote.ts";

type DeleteForm = ReturnType<typeof deleteProject.for>;

export interface ProjectDeleteAction {
  readonly form: DeleteForm;
  /** Spread on the `<form>`: submits and reports a server refusal. */
  readonly enhanced: ReturnType<DeleteForm["enhance"]>;
}

/**
 * A form of its own per project. `onRefused` runs when the server answered with issues instead of
 * redirecting. `projectId` is read once: the caller is remounted per project.
 */
export function useProjectDelete(
  projectId: () => string,
  onRefused: () => void,
): ProjectDeleteAction {
  const form = deleteProject.for(projectId());
  return {
    form,
    enhanced: form.enhance(async (submitted) => {
      if (!(await submitted.submit())) onRefused();
    }),
  };
}
