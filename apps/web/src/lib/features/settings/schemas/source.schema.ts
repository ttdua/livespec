import * as v from "valibot";

/** Shape checks only; URL and path rules are refused by the skill library on the field. */
export const sourceFormSchema = v.variant("kind", [
  v.object({ kind: v.literal("git"), url: v.string(), ref: v.string() }),
  v.object({ kind: v.literal("folder"), path: v.string() }),
]);

export const sourceIdSchema = v.pipe(v.number(), v.integer(), v.minValue(1));
