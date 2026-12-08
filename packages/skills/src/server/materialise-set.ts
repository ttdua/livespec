import type { SkillLibraryDeps } from "./deps.ts";
import type { PathedSkill } from "./deliver.ts";
import type { Pinned } from "./pin.ts";

/** Writes each pinned skill under the data dir and returns its folder, in set order. */
export async function materialiseSet(
  deps: SkillLibraryDeps,
  pinned: readonly Pinned[],
): Promise<readonly PathedSkill[]> {
  const out: PathedSkill[] = [];
  for (const p of pinned) {
    const path = await deps.materialiser.ensure({
      name: p.name,
      contentHash: p.contentHash,
      files: p.files,
    });
    out.push({ name: p.name, path });
  }
  return out;
}
