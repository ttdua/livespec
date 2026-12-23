import { domainError, err, ok, type Async, type SessionRole } from "@livespec/contracts";
import type { PackSkill, PackSkills } from "../../src/ports.ts";

type Packs = Record<string, Record<string, Partial<Record<SessionRole, readonly PackSkill[]>>>>;

export class InMemoryPackSkills implements PackSkills {
  constructor(private readonly packs: Packs) {}

  async skillsFor(q: {
    packVersionId: string;
    phaseId: string;
    role: SessionRole;
  }): Async<readonly PackSkill[], "not-found"> {
    const pack = this.packs[q.packVersionId];
    if (!pack) return err(domainError("not-found", `unknown pack version ${q.packVersionId}`));
    return ok(pack[q.phaseId]?.[q.role] ?? []);
  }
}

export const emptyPackSkills: PackSkills = {
  async skillsFor() {
    return ok([]);
  },
};
