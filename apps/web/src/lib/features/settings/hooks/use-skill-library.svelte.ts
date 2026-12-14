import { getSkillLibrary, importSkillSource, updateSkillSource } from "../remote/skills.remote.ts";

export type SourceUpdateForm = ReturnType<typeof updateSkillSource.for>;

export interface SkillLibraryHook {
  readonly library: ReturnType<typeof getSkillLibrary>;
  readonly importForm: typeof importSkillSource;
  /** One update form per source row. */
  update(sourceId: number): SourceUpdateForm;
}

export function useSkillLibrary(): SkillLibraryHook {
  return {
    get library() {
      return getSkillLibrary();
    },
    importForm: importSkillSource,
    update: (sourceId) => updateSkillSource.for(sourceId),
  };
}
