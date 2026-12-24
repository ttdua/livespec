import { saveProjectModels } from "../remote/project-settings.remote.ts";

export interface ProjectModels {
  readonly form: typeof saveProjectModels;
}

export function useProjectModels(): ProjectModels {
  return { form: saveProjectModels };
}
