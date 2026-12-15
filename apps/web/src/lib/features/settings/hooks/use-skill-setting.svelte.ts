import { setProjectSkill } from "../remote/project-settings.remote.ts";

export type SkillSettingForm = ReturnType<typeof setProjectSkill.for>;

export interface SkillSetting {
  /** One form per skill row. */
  row(name: string): SkillSettingForm;
}

export function useSkillSetting(): SkillSetting {
  return { row: (name) => setProjectSkill.for(name) };
}
