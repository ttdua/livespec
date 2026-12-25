import { initSpecs } from "../remote/project-settings.remote.ts";

export interface SpecInitAction {
  /** `result` is `{ started }`, the change the port returned. */
  readonly form: ReturnType<typeof initSpecs.for>;
}

/**
 * A form of its own per project: issues and result of one never show for another.
 * `projectId` is read once: the caller is remounted per project.
 */
export function useSpecInit(projectId: () => string): SpecInitAction {
  return { form: initSpecs.for(projectId()) };
}
