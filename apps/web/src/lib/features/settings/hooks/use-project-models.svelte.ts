import { saveProjectModels } from "../remote/project-settings.remote.ts";

export interface ProjectModels {
  readonly form: ReturnType<typeof saveProjectModels.for>;
}

/**
 * A form of its own per project: fields, issues and result of one never show for another.
 * `projectId` is read once: the caller is remounted per project.
 */
export function useProjectModels(projectId: () => string): ProjectModels {
  return { form: saveProjectModels.for(projectId()) };
}
