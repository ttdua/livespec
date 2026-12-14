import { initSpecs } from "../remote/project-settings.remote.ts";

export interface SpecInitAction {
  /** `result` is `{ started }`, the change the port returned. */
  readonly form: typeof initSpecs;
}

export function useSpecInit(): SpecInitAction {
  return { form: initSpecs };
}
