import {
  domainError,
  err,
  ok,
  parseId,
  type AgentId,
  type Async,
  type ProjectMode,
} from "@livespec/contracts";
import type { LibraryServerView, McpLibrary, RuntimeView } from "@livespec/mcp-library";
import type { ModelPools } from "@livespec/model-pools/server";
import type { PackList, PacksService } from "@livespec/packs";
import type { ProjectService } from "@livespec/projects";
import type { ProjectSkillSetting, SkillRecord } from "@livespec/skills";
import type { SkillLibrary } from "@livespec/skills/server";
import type { SpecInit, SpecInitState } from "./spec-init.ts";

export type ProjectSettingsView = {
  readonly project: {
    readonly id: string;
    readonly name: string;
    readonly settingsVersion: number;
    readonly workflowPack: string;
    readonly writableFolders: readonly string[];
    readonly clonePath: string;
    readonly mode: ProjectMode;
    readonly frontier: boolean;
  };
  readonly packs: PackList;
  readonly skills: readonly { skill: SkillRecord; setting: ProjectSkillSetting }[];
  readonly mcp: readonly LibraryServerView[];
  readonly runtime: readonly { agentId: string; view: RuntimeView }[];
  readonly specInit: SpecInitState;
};

/** The services the view reads; each is called a fixed number of times (runtime: once per agent). */
export type ProjectSettingsSources = {
  projects: Pick<ProjectService, "get">;
  packs: Pick<PacksService, "list">;
  skills: Pick<SkillLibrary, "listSkills" | "projectSkills">;
  mcp: Pick<McpLibrary, "listServers" | "runtimeTools">;
  pools: Pick<ModelPools, "listAgents">;
  specInit: Pick<SpecInit, "state">;
};

/** The page view of one project; `project-not-found` for a malformed or unknown id. */
export async function projectSettingsView(
  s: ProjectSettingsSources,
  rawId: string,
): Async<ProjectSettingsView, "project-not-found"> {
  const id = parseId("project", rawId);
  if (!id.ok) return err(domainError("project-not-found", "Project not found"));
  const project = await s.projects.get(id.value);
  if (!project.ok) return err(project.error);
  const [packs, skills, settings, mcp, agents, specInit] = await Promise.all([
    s.packs.list(id.value),
    s.skills.listSkills(),
    s.skills.projectSkills(id.value),
    s.mcp.listServers(id.value),
    s.pools.listAgents(),
    s.specInit.state(id.value),
  ]);
  const settingByName = new Map(settings.map((setting) => [setting.name, setting]));
  const runtime = await Promise.all(
    agents.map(async (agent: { id: AgentId }) => ({
      agentId: agent.id,
      view: await s.mcp.runtimeTools({ projectId: id.value, agentId: agent.id }),
    })),
  );
  const { repo, settings: projectSettings } = project.value;
  return ok({
    project: {
      id: rawId,
      name: `${repo.owner}/${repo.name}`,
      settingsVersion: projectSettings.version,
      workflowPack: projectSettings.value.workflowPack,
      writableFolders: projectSettings.value.writableFolders,
      clonePath: project.value.clonePath,
      mode: projectSettings.value.mode,
      frontier: projectSettings.value.frontier,
    },
    packs,
    skills: skills.flatMap((skill) => {
      const setting = settingByName.get(skill.name);
      return setting === undefined ? [] : [{ skill, setting }];
    }),
    mcp,
    runtime,
    specInit,
  });
}
