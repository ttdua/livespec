import { OUTBOX_RETENTION_CHOICES } from "@livespec/projects/retention";
import * as v from "valibot";
import { shownVersion } from "./fields.ts";

/**
 * Types only: ranges and the shaping ≤ total rule are refused by the app settings service. The
 * retention `select` posts a string, so that field is a picklist of the three choices (1, 7, 30)
 * turned into a number; other ranges are refused by the service.
 */
export const appSettingsFormSchema = v.object({
  expectedVersion: shownVersion,
  projectsRoot: v.string(),
  totalSessions: v.number(),
  shapingSessions: v.number(),
  outboxRetentionDays: v.pipe(
    v.picklist(OUTBOX_RETENTION_CHOICES.map(String)),
    v.transform(Number),
  ),
});
