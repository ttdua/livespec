import { deleteProject } from "../remote/project-settings.remote.ts";

export interface ProjectDeleteAction {
  readonly form: typeof deleteProject;
}

export function useProjectDelete(): ProjectDeleteAction {
  return { form: deleteProject };
}
