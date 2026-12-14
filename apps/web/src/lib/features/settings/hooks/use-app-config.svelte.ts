import { getAppConfig, saveAppConfig } from "../remote/app-config.remote.ts";

export interface AppConfigHook {
  readonly config: ReturnType<typeof getAppConfig>;
  /** The form: `fields`, `result` (`{ saved: true }` after a save), `pending`. */
  readonly form: typeof saveAppConfig;
}

/** A successful save resets the form to the stored values, so the DSN input and "Clear DSN" start empty again. */
export function useAppConfig(): AppConfigHook {
  return {
    get config() {
      return getAppConfig();
    },
    form: saveAppConfig,
  };
}
