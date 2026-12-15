import { deleteProject } from "../remote/project-settings.remote.ts";

export interface ProjectDeleteAction {
  readonly form: typeof deleteProject;
  /** Spread on the `<form>`: submits and reports a server refusal. */
  readonly enhanced: ReturnType<typeof deleteProject.enhance>;
}

/** `onRefused` runs when the server answered with issues instead of redirecting. */
export function useProjectDelete(onRefused: () => void): ProjectDeleteAction {
  return {
    form: deleteProject,
    enhanced: deleteProject.enhance(async (form) => {
      if (!(await form.submit())) onRefused();
    }),
  };
}
