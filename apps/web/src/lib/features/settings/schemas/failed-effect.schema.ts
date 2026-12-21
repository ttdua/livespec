import * as v from "valibot";

/** The id of a failed effect; a hidden input posts it as a string. */
export const failedEffectIdSchema = v.object({
  id: v.pipe(v.string(), v.toNumber(), v.integer(), v.minValue(1)),
});
