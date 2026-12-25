import type { ConfigSettings } from "@livespec/config";
import { singleton, value, type Registry } from "@livespec/di";
import type { DeciderList } from "@livespec/decider-system-one/server";
import type { McpLibrary } from "@livespec/mcp-library";
import type { ModelPools } from "@livespec/model-pools/server";
import type { PacksService } from "@livespec/packs";
import type { ProjectService } from "@livespec/projects";
import type { SkillLibrary } from "@livespec/skills/server";
import { unavailableSpecInit } from "#lib/features/settings/server/spec-init.ts";
import type { FailedEffects } from "./wire-effects.ts";
import { ConfigSettingsToken, SpecInitToken } from "./tokens.ts";
import type { AppAdapters } from "./wire.ts";

/** Dev seam: wraps a bound settings service (the dev fixture counts its read calls). */
export interface SettingsDecorators {
  skills?: (s: SkillLibrary) => SkillLibrary;
  mcp?: (s: McpLibrary) => McpLibrary;
  packs?: (s: PacksService) => PacksService;
  projects?: (s: ProjectService) => ProjectService;
  failedEffects?: (s: FailedEffects) => FailedEffects;
  pools?: (s: ModelPools) => ModelPools;
  deciders?: (s: DeciderList) => DeciderList;
}

/** The service, wrapped by `decorator` when there is one. */
export const decorated = <T>(decorator: ((service: T) => T) | undefined, service: T): T =>
  decorator === undefined ? service : decorator(service);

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
