import { getFailedEffects, retryFailedEffect } from "../remote/failed-effects.remote.ts";

export type FailedEffectRetryForm = ReturnType<typeof retryFailedEffect.for>;

export interface FailedEffectsHook {
  readonly effects: ReturnType<typeof getFailedEffects>;
  retry(id: number): FailedEffectRetryForm;
}

export function useFailedEffects(): FailedEffectsHook {
  return {
    get effects() {
      return getFailedEffects();
    },
    retry: (id) => retryFailedEffect.for(String(id)),
  };
}
