import type { DeciderList } from "@livespec/decider-system-one/server";
import type { McpLibrary } from "@livespec/mcp-library";
import type { ModelPools } from "@livespec/model-pools/server";
import type { PacksService } from "@livespec/packs";
import type { ProjectService } from "@livespec/projects";
import type { SkillLibrary } from "@livespec/skills/server";
import type { FailedEffects } from "#lib/server/composition/wire-effects.ts";
import type { SettingsDecorators } from "#lib/server/composition/wire-settings.ts";

/** Dev-only counter of the read calls the settings pages make, for the request-count proofs. */
export interface SettingsCounter {
  readonly decorators: SettingsDecorators;
  /** Total calls, or the calls of one `service.method` such as `skills.listSkills`. */
  calls(key?: string): number;
  reset(): void;
}

export function settingsCounters(): SettingsCounter {
  const counts = new Map<string, number>();
  /** Counts the call, then runs it. */
  const counted = <T>(key: string, call: () => T): T => {
    counts.set(key, (counts.get(key) ?? 0) + 1);
    return call();
  };
  const decorators: SettingsDecorators = {
    pools: (s): ModelPools => ({
      ...s,
      listAgents: () => counted("pools.listAgents", () => s.listAgents()),
      listModels: (agentId) => counted("pools.listModels", () => s.listModels(agentId)),
      eligibleModels: (filter) => counted("pools.eligibleModels", () => s.eligibleModels(filter)),
      listProviders: () => counted("pools.listProviders", () => s.listProviders()),
    }),
    deciders: (s): DeciderList => ({
      ...s,
      listDeciders: () => counted("deciders.listDeciders", () => s.listDeciders()),
    }),
    skills: (s): SkillLibrary => ({
      ...s,
      listSources: () => counted("skills.listSources", () => s.listSources()),
      listSkills: () => counted("skills.listSkills", () => s.listSkills()),
      listVersions: (name) => counted("skills.listVersions", () => s.listVersions(name)),
      listAllVersions: () => counted("skills.listAllVersions", () => s.listAllVersions()),
      projectSkills: (id) => counted("skills.projectSkills", () => s.projectSkills(id)),
    }),
    mcp: (s): McpLibrary => ({
      ...s,
      listServers: (id) => counted("mcp.listServers", () => s.listServers(id)),
      runtimeTools: (q) => counted("mcp.runtimeTools", () => s.runtimeTools(q)),
    }),
    packs: (s): PacksService => ({
      ...s,
      list: (id) => counted("packs.list", () => s.list(id)),
    }),
    failedEffects: (s): FailedEffects => ({
      ...s,
      list: () => counted("failedEffects.list", () => s.list()),
    }),
    projects: (s): ProjectService => ({
      ...s,
      get: (id) => counted("projects.get", () => s.get(id)),
      list: () => counted("projects.list", () => s.list()),
    }),
  };
  return {
    decorators,
    calls: (key) =>
      key === undefined
        ? [...counts.values()].reduce((sum, n) => sum + n, 0)
        : (counts.get(key) ?? 0),
    reset: () => counts.clear(),
  };
}
