import {
  getAppSettings,
  getAppSettingsVersion,
  saveAppSettings,
} from "../remote/app-settings.remote.ts";

export interface AppSettingsLive {
  readonly settings: ReturnType<typeof getAppSettings>;
  readonly fields: typeof saveAppSettings.fields;
  readonly form: ReturnType<typeof saveAppSettings.enhance>;
  /** The version the form was loaded at; a save with an older one is refused (`settings-conflict`). */
  readonly expectedVersion: number | undefined;
}

class AppSettingsHook implements AppSettingsLive {
  readonly fields = saveAppSettings.fields;
  /** Pinned at load and after an own save: a change from elsewhere shows live but is not overwritten. */
  #loadedAt = $state<number>();
  #seen: number | undefined;

  constructor() {
    const version = getAppSettingsVersion();
    $effect(() => {
      const current = version.current;
      if (current === undefined) return;
      if (this.#seen !== undefined && this.#seen !== current) void getAppSettings().refresh();
      this.#seen = current;
    });
    $effect(() => {
      this.#loadedAt ??= getAppSettings().current?.version;
    });
  }

  get settings() {
    return getAppSettings();
  }

  get expectedVersion() {
    return this.#loadedAt;
  }

  get form() {
    return saveAppSettings.enhance(async (form) => {
      if (!(await form.submit())) return;
      form.element.reset();
      this.#loadedAt = getAppSettings().current?.version;
    });
  }
}

export function useAppSettingsLive(): AppSettingsLive {
  return new AppSettingsHook();
}
