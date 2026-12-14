import * as v from "valibot";

/** Types only: ranges and the shaping ≤ total rule are refused by the app settings service. */
export const appSettingsFormSchema = v.object({
  expectedVersion: v.pipe(v.number(), v.integer(), v.minValue(1)),
  projectsRoot: v.string(),
  totalSessions: v.number(),
  shapingSessions: v.number(),
});
