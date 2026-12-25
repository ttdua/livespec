import { tick } from "svelte";
import { createMutationCover } from "#lib/shared/domain/mutation-cover.ts";
import { getAppSettings, getAppSettingsVersion } from "../remote/app-settings.remote.ts";

const COVER_KEY = "app-settings";

const saves = createMutationCover<void>((release) => void tick().then(release));

export interface AppSettingsFollow {
  /** Runs a form that saves the app settings; its response brings them, so no read is added. */
  readonly save: <T>(submit: () => Promise<T>) => Promise<T>;
}

class Follow implements AppSettingsFollow {
  #releases = $state(0);

  constructor() {
    const version = getAppSettingsVersion();
    $effect(() => saves.onRelease(COVER_KEY, () => void this.#releases++));
    $effect(() => {
      void this.#releases;
      const live = version.current;
      const loaded = getAppSettings().current?.version;
      if (live === undefined || loaded === undefined || saves.covered(COVER_KEY)) return;
      if (loaded < live) void getAppSettings().refresh();
    });
  }

  readonly save = <T>(submit: () => Promise<T>): Promise<T> =>
    saves.run(COVER_KEY, submit, () => undefined);
}

/**
 * Re-reads `getAppSettings` when the loaded version is behind the live one, once no save of this
 * page runs. Call it while a component initialises.
 */
export function useAppSettingsFollow(): AppSettingsFollow {
  return new Follow();
}
