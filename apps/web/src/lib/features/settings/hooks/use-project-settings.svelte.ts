import { getProjectSettings } from "../remote/project-settings.remote.ts";

export interface ProjectSettings {
  /** The page query: pack, skills, MCP servers, runtime tools and spec init of the project. */
  readonly view: ReturnType<typeof getProjectSettings>;
}

/** Only reads the page query; each section has its own form hook. */
export function useProjectSettings(projectId: () => string): ProjectSettings {
  const view = $derived(getProjectSettings(projectId()));
  return {
    get view() {
      return view;
    },
  };
}
