import { getAppSettings, saveReviewerIndependence } from "../remote/app-settings.remote.ts";
import { useAppSettingsFollow } from "./use-app-settings-follow.svelte.ts";

export interface ReviewerIndependence {
  /** The app settings shown; the switch sends their version. */
  readonly settings: ReturnType<typeof getAppSettings>;
  readonly fields: typeof saveReviewerIndependence.fields;
  readonly pending: number;
  readonly form: ReturnType<typeof saveReviewerIndependence.enhance>;
}

export function useReviewerIndependence(): ReviewerIndependence {
  const follow = useAppSettingsFollow();
  return {
    get settings() {
      return getAppSettings();
    },
    fields: saveReviewerIndependence.fields,
    get pending() {
      return saveReviewerIndependence.pending;
    },
    get form() {
      return saveReviewerIndependence.enhance(async (form) => {
        await follow.save(() => form.submit());
      });
    },
  };
}
