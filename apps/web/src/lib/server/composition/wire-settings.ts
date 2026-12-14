import type { ConfigSettings } from "@livespec/config";
import { singleton, value, type Registry } from "@livespec/di";
import { unavailableSpecInit } from "#lib/features/settings/server/spec-init.ts";
import { ConfigSettingsToken, SpecInitToken } from "./tokens.ts";
import type { AppAdapters } from "./wire.ts";

/** Binds the settings seams: the config settings service and the spec-init port. */
export function bindSettings(
  registry: Registry,
  a: Pick<AppAdapters, "configSettings" | "specInit">,
): Registry {
  const { configSettings } = a;
  return registry
    .bind(
      ConfigSettingsToken,
      singleton((): ConfigSettings => {
        if (configSettings === undefined) throw new Error("config settings are not wired");
        return configSettings;
      }),
    )
    .bind(SpecInitToken, value(a.specInit ?? unavailableSpecInit));
}
