import { err, domainError, ok } from "@livespec/contracts";
import type { PackSkill, PackSkills } from "@livespec/skills";
import type { PackRepository } from "./ports.ts";

/** Serves the skills a stored pack version assigns to a phase and role: required first, then optional. */
export function createPackSkills(repo: PackRepository): PackSkills {
  return {
    async skillsFor({ packVersionId, phaseId, role }) {
      const version = await repo.version(packVersionId);
      if (version === undefined) {
        return err(
          domainError("not-found", `pack version ${packVersionId} not found`, { packVersionId }),
        );
      }
      const set = version.manifest.phases.find((p) => p.id === phaseId)?.skills[role];
      if (set === undefined) return ok([]);
      const byName = new Map(version.skills.map((s) => [s.name, s]));
      const skills = [...set.required, ...set.optional]
        .map((name) => byName.get(name))
        .filter((s): s is PackSkill => s !== undefined);
      return ok(skills);
    },
  };
}
