import { domainError, err, type Async, type ProjectId } from "@livespec/contracts";

export type SpecInitState =
  | { readonly available: false; readonly reason: string }
  | {
      readonly available: true;
      readonly openChange: { readonly id: string; readonly name: string } | null;
    };

/** Starts spec initialisation of a project; bound by `spec-init`, until then `unavailableSpecInit`. */
export interface SpecInit {
  state(projectId: ProjectId): Promise<SpecInitState>;
  start(projectId: ProjectId): Async<{ id: string; name: string }, "unavailable" | "already-open">;
}

export const SPEC_INIT_UNAVAILABLE = "Spec init is not available yet.";

export const unavailableSpecInit: SpecInit = {
  state: async () => ({ available: false, reason: SPEC_INIT_UNAVAILABLE }),
  start: async () => err(domainError("unavailable", SPEC_INIT_UNAVAILABLE)),
};
