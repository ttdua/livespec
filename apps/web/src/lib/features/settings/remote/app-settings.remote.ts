import { form, getRequestEvent, query } from "$app/server";
import { appScope } from "#lib/server/composition/app-scope.ts";
import { AppSettingsToken, EventBusToken } from "#lib/server/composition/tokens.ts";
import { invalidFromDomain } from "#lib/server/remote/domain-error.ts";
import { appSettingsFormSchema } from "../schemas/app-settings.schema.ts";
import { reviewerIndependenceSchema } from "../schemas/reviewer-independence.schema.ts";
import {
  appSettingsFormError,
  appSettingsVersions,
  changeReviewerIndependence,
} from "../server/app-settings.service.ts";

const settings = () => getRequestEvent().locals.scope.resolve(AppSettingsToken);

export const getAppSettings = query(async () => settings().get());

/** The app settings version; the page refreshes `getAppSettings` when it changes. */
export const getAppSettingsVersion = query.live(async () => {
  // Read the abort signal before the first await: the request event is gone afterwards.
  const abort = getRequestEvent().request.signal;
  const scope = await appScope();
  return appSettingsVersions(scope.resolve(AppSettingsToken), scope.resolve(EventBusToken), abort);
});

export const saveAppSettings = form(
  appSettingsFormSchema,
  async ({
    expectedVersion,
    projectsRoot,
    totalSessions,
    shapingSessions,
    outboxRetentionDays,
  }) => {
    const result = await settings().change(expectedVersion, {
      projectsRoot,
      limits: { totalSessions, shapingSessions },
      outboxRetentionDays,
    });
    if (!result.ok) invalidFromDomain(appSettingsFormError(result.error));
    getAppSettings().set(result.value);
  },
);

export const saveReviewerIndependence = form(reviewerIndependenceSchema, async (data) => {
  const result = await changeReviewerIndependence(settings(), data);
  getAppSettings().set(await settings().get());
  if (!result.ok) invalidFromDomain(result.error);
});
