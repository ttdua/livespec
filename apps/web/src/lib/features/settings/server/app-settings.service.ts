import { isRecord, type DomainError, type EventBus } from "@livespec/contracts";
import type { AppSettingsService } from "@livespec/projects";
import { liveValue } from "#lib/server/live/live-value.ts";

const SETTINGS_PREFIX = /^settings\.(limits\.)?/;

/**
 * Re-keys `invalid-settings` issues (`settings.limits.shapingSessions`) to the flat form field
 * names (`shapingSessions`); other errors pass through.
 */
export function appSettingsFormError(error: DomainError<string>): DomainError<string> {
  const issues = error.details?.["issues"];
  if (!Array.isArray(issues)) return error;
  const rekeyed = issues.map((issue: unknown) =>
    isRecord(issue) && typeof issue["path"] === "string"
      ? { ...issue, path: issue["path"].replace(SETTINGS_PREFIX, "") }
      : issue,
  );
  return { ...error, details: { ...error.details, issues: rekeyed } };
}

/** Changes only reviewer independence, from the settings version the switch was shown with. */
export function changeReviewerIndependence(
  settings: Pick<AppSettingsService, "change">,
  {
    expectedVersion,
    reviewerIndependence,
  }: { expectedVersion: number; reviewerIndependence: boolean },
) {
  return settings.change(expectedVersion, { reviewerIndependence });
}

/** The app settings version now and after each `app.settings-changed`. */
export function appSettingsVersions(
  settings: Pick<AppSettingsService, "get">,
  bus: EventBus,
  abort: AbortSignal,
): AsyncGenerator<number> {
  return liveValue(
    async () => (await settings.get()).version,
    (onSignal) => bus.subscribe("app.settings-changed", () => onSignal()),
    abort,
  );
}
