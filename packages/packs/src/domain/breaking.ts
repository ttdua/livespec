import type { PackSkill } from "@livespec/skills";
import { skillReferences, type PackManifest } from "./manifest.ts";

/** Skills the current manifest references that the next snapshot no longer holds. */
export function breakingSkills(
  current: PackManifest,
  next: readonly PackSkill[],
): readonly string[] {
  const present = new Set(next.map((s) => s.name));
  const missing = new Set(
    skillReferences(current)
      .map((r) => r.name)
      .filter((name) => !present.has(name)),
  );
  return [...missing];
}
