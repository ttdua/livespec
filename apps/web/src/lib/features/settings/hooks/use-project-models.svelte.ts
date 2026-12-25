import { saveProjectModels } from "../remote/project-settings.remote.ts";

export interface ProjectModels {
  readonly form: ReturnType<typeof saveProjectModels.for>;
}

/** A form of its own per project: fields, issues and result of one never show for another. */
export function useProjectModels(projectId: () => string): ProjectModels {
  return { form: saveProjectModels.for(projectId()) };
}
