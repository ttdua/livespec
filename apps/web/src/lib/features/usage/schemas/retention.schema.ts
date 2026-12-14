import * as v from "valibot";

/** Range is refused by `UsageSettingsService.update` (issue at `retentionDays`). */
export const retentionFormSchema = v.object({
  expectedVersion: v.pipe(v.number(), v.integer(), v.minValue(1)),
  retentionDays: v.number(),
});
