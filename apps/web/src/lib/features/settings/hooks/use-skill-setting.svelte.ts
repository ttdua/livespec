import { setProjectSkill } from "../remote/project-settings.remote.ts";

export type SkillSettingForm = ReturnType<typeof setProjectSkill.for>;

export interface SkillSetting {
  /** One form per project and skill row. */
  row(name: string): SkillSettingForm;
}

export function useSkillSetting(projectId: () => string): SkillSetting {
  return { row: (name) => setProjectSkill.for(`${projectId()}:${name}`) };
}
