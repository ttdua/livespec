import { err, ok, type DomainError, type Result } from "@livespec/contracts";
import { decideChange, type SettingsChange } from "./decide.ts";
import { isAbsolutePath } from "./fields.ts";
import { invalidSettings, type InvalidSettings } from "./issues.ts";
import {
  DEFAULT_OUTBOX_RETENTION_DAYS,
  type AppSettings,
  type AppSettingsPatch,
  type Versioned,
} from "./values.ts";

export function defaultAppSettings(home: string): Result<AppSettings, InvalidSettings> {
  if (!isAbsolutePath(home)) {
    return err(invalidSettings([{ path: "home", message: "must be an absolute path" }]));
  }
  return ok({
    projectsRoot: `${home.replace(/\/+$/, "")}/ls_projects`,
    limits: { totalSessions: 8, shapingSessions: 2 },
    reviewerIndependence: false,
    outboxRetentionDays: DEFAULT_OUTBOX_RETENTION_DAYS,
  });
}

export function changeAppSettings(
  current: Versioned<AppSettings>,
  expectedVersion: number,
  patch: AppSettingsPatch,
  now: Date,
): Result<SettingsChange<AppSettings>, DomainError<"settings-conflict">> {
  const { value } = current;
  const merged: AppSettings = {
    projectsRoot: patch.projectsRoot ?? value.projectsRoot,
    limits: { ...value.limits, ...patch.limits },
    reviewerIndependence: patch.reviewerIndependence ?? value.reviewerIndependence,
    outboxRetentionDays: patch.outboxRetentionDays ?? value.outboxRetentionDays,
  };
  return decideChange(current, expectedVersion, merged, now);
}
