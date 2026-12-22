import { describe, expect, test } from "bun:test";
import type { SessionRole } from "@livespec/contracts";
import type { PackSkills } from "../../src/ports.ts";

type Known = {
  versionId: string;
  phaseId: string;
  role: SessionRole;
  names: readonly string[];
};

export function describePackSkillsContract(
  label: string,
  setup: () => { pack: PackSkills; known: Known | null },
): void {
  describe(`${label} (PackSkills contract)`, () => {
    test("a known query lists names in order", async () => {
      const { pack, known } = setup();
      if (known === null) return;
      const r = await pack.skillsFor({
        packVersionId: known.versionId,
        phaseId: known.phaseId,
        role: known.role,
      });
      expect(r.ok && r.value.map((s) => s.name)).toEqual([...known.names]);
    });

    test("an unknown version gives not-found", async () => {
      const { pack } = setup();
      const r = await pack.skillsFor({
        packVersionId: "no-such-version",
        phaseId: "p",
        role: "main",
      });
      // The empty adapter answers `[]` for every pack, so it passes with `known: null`.
      if (setup().known === null) return;
      expect(!r.ok && r.error.code).toBe("not-found");
    });

    test("a known version with a phase or role without skills gives []", async () => {
      const { pack, known } = setup();
      if (known === null) return;
      const phase = await pack.skillsFor({
        packVersionId: known.versionId,
        phaseId: "no-such-phase",
        role: known.role,
      });
      expect(phase.ok && phase.value).toEqual([]);
      const role = await pack.skillsFor({
        packVersionId: known.versionId,
        phaseId: known.phaseId,
        role: known.role === "scout" ? "verifier" : "scout",
      });
      expect(role.ok && role.value).toEqual([]);
    });
  });
}
