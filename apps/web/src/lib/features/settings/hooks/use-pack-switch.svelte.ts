import { switchPack } from "../remote/project-settings.remote.ts";

export interface PackSwitch {
  readonly form: ReturnType<typeof switchPack.for>;
}

/**
 * A form of its own per project: fields and issues of one never show for another.
 * `projectId` is read once: the caller is remounted per project.
 */
export function usePackSwitch(projectId: () => string): PackSwitch {
  return { form: switchPack.for(projectId()) };
}
