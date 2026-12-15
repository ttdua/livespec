import type { Resolver } from "@livespec/di";
import {
  McpLibraryToken,
  ModelPoolsToken,
  PacksToken,
  ProjectsToken,
  SkillLibraryToken,
  SpecInitToken,
} from "#lib/server/composition/tokens.ts";
import type { ProjectSettingsSources } from "./project-settings.service.ts";

/** The services behind the project settings view, resolved from a scope. */
export const projectSettingsSources = (scope: Resolver): ProjectSettingsSources => ({
  projects: scope.resolve(ProjectsToken),
  packs: scope.resolve(PacksToken),
  skills: scope.resolve(SkillLibraryToken),
  mcp: scope.resolve(McpLibraryToken),
  pools: scope.resolve(ModelPoolsToken),
  specInit: scope.resolve(SpecInitToken),
});
