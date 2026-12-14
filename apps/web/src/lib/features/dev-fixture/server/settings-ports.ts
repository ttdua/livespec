import type { Resolver } from "@livespec/di";
import {
  AppSettingsToken,
  ConfigSettingsToken,
  McpLibraryToken,
  ModelPoolsToken,
  PacksToken,
  ProjectsToken,
  SkillLibraryToken,
  StoreToken,
} from "#lib/server/composition/tokens.ts";
import { fixtureFolders, fixtureHandles } from "./handles.ts";
import type { SettingsResetPorts } from "./settings-reset.ts";
import type { SettingsSeedPorts } from "./settings-seed.ts";

/** Binds the seeding ports to the services of an app scope. */
export function settingsSeedPorts(scope: Resolver): SettingsSeedPorts {
  const handles = fixtureHandles();
  return {
    projects: scope.resolve(ProjectsToken),
    packs: scope.resolve(PacksToken),
    skills: scope.resolve(SkillLibraryToken),
    mcp: scope.resolve(McpLibraryToken),
    pools: scope.resolve(ModelPoolsToken),
    holders: handles.holders,
    specInit: handles.specInit,
    config: scope.resolve(ConfigSettingsToken),
    paths: fixtureFolders(),
    ledger: handles.settingsLedger,
  };
}

/** Binds the reset ports to the services of an app scope. */
export function settingsResetPorts(scope: Resolver): SettingsResetPorts {
  const handles = fixtureHandles();
  return {
    db: scope.resolve(StoreToken),
    projects: scope.resolve(ProjectsToken),
    holders: handles.holders,
    specInit: handles.specInit,
    config: scope.resolve(ConfigSettingsToken),
    appSettings: scope.resolve(AppSettingsToken),
    paths: fixtureFolders(),
    ledger: handles.settingsLedger,
  };
}
