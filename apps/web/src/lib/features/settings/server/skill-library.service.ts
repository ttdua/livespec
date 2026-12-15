import type { Async } from "@livespec/contracts";
import type { SkillLibrary } from "@livespec/skills/server";
import type {
  SkillRecord,
  SkillVersion,
  SourceRecord,
  SourceSpec,
  UpdateResult,
} from "@livespec/skills";
import { err, ok, type Result } from "@livespec/contracts";
import { skillSourceIssues, type FormIssue } from "../domain/messages.ts";

export type SkillLibraryView = {
  readonly sources: readonly SourceRecord[];
  readonly skills: readonly (SkillRecord & { readonly versions: readonly SkillVersion[] })[];
};

/** What the page view reads: three calls whatever the number of skills. */
export type SkillLibraryReads = Pick<
  SkillLibrary,
  "listSources" | "listSkills" | "listAllVersions"
>;

/** Every source and skill with its versions, newest first. */
export async function skillLibraryView(library: SkillLibraryReads): Promise<SkillLibraryView> {
  const [sources, skills, versions] = await Promise.all([
    library.listSources(),
    library.listSkills(),
    library.listAllVersions(),
  ]);
  return {
    sources,
    skills: skills.map((skill) => ({
      ...skill,
      versions: [...(versions.get(skill.name) ?? [])].toReversed(),
    })),
  };
}

async function refused<T>(run: Async<T, string>): Promise<Result<T, FormIssue[]>> {
  const result = await run;
  return result.ok ? ok(result.value) : err(skillSourceIssues(result.error));
}

/** Imports a source; a failure becomes form issues. */
export const importSkillSource = (
  library: Pick<SkillLibrary, "importSource">,
  spec: SourceSpec,
): Promise<Result<readonly string[], FormIssue[]>> =>
  refused(library.importSource(spec).then((r) => (r.ok ? ok(r.value.skills) : r)));

/** Updates a source; a failure becomes form issues. */
export const updateSkillSource = (
  library: Pick<SkillLibrary, "updateSource">,
  id: number,
): Promise<Result<UpdateResult, FormIssue[]>> => refused(library.updateSource(id));
