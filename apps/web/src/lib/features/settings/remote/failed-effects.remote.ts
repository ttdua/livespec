import { form, getRequestEvent, query } from "$app/server";
import { FailedEffectsToken } from "#lib/server/composition/tokens.ts";
import { failedEffectIdSchema } from "../schemas/failed-effect.schema.ts";
import { toFailedEffectView } from "../server/failed-effects.ts";

const failedEffects = () => getRequestEvent().locals.scope.resolve(FailedEffectsToken);

export const getFailedEffects = query(async () =>
  (await failedEffects().list()).map(toFailedEffectView),
);

/** Retries one failed effect; retrying one no longer failed changes nothing. */
export const retryFailedEffect = form(failedEffectIdSchema, async ({ id }) => {
  await failedEffects().retry(id);
  getFailedEffects().set((await failedEffects().list()).map(toFailedEffectView));
});
