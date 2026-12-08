import { ok, type Async, type ProjectId } from "@livespec/contracts";
import { validateSetting } from "../domain/settings.ts";
import type { ProjectSkillSetting, SettingInput } from "../domain/values.ts";
import { readRepos, type SkillLibraryDeps } from "./deps.ts";
import { inUnit } from "./source-support.ts";

const defaultSetting = (name: string): ProjectSkillSetting => ({
  name,
  enabled: true,
  roles: null,
  phaseKinds: null,
});

/** Every library skill with the project's override, or the default. */
export async function projectSkills(
  deps: SkillLibraryDeps,
  projectId: ProjectId,
): Promise<readonly ProjectSkillSetting[]> {
  const repo = readRepos(deps.db);
  const rows = new Map((await repo.settings(projectId)).map((s) => [s.name, s]));
  return (await repo.listSkills()).map((s) => rows.get(s.name) ?? defaultSetting(s.name));
}

export async function setProjectSkill(
  deps: SkillLibraryDeps,
  input: { projectId: ProjectId; name: string; setting: SettingInput },
): Async<ProjectSkillSetting, "invalid-setting"> {
  const known = new Set((await readRepos(deps.db).listSkills()).map((s) => s.name));
  const checked = validateSetting(input.name, input.setting, known);
  if (!checked.ok) return checked;
  const setting = checked.value;
  await inUnit(deps, async (tx) => {
    if (setting === "default") await tx.deleteSetting(input.projectId, input.name);
    else await tx.putSetting(input.projectId, setting);
  });
  return ok(setting === "default" ? defaultSetting(input.name) : setting);
}
