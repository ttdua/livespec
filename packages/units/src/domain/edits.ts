import type { BuildMode, CapabilityTag, Difficulty } from "@livespec/contracts";
import type { UnitClassification } from "./unit.ts";
import { sameTags } from "./tags.ts";

/** The classification a user wants for one unit of a plan: every value, not a patch. */
export type ClassificationEdit = {
  /** The unit id. */
  readonly unit: string;
  readonly difficulty: Difficulty;
  readonly tags: readonly CapabilityTag[];
  readonly buildMode: BuildMode;
};

/** One line per field `edit` changes on `unit`; none when it changes nothing. */
export function editLines(
  unit: { readonly name: string; readonly classification: UnitClassification },
  edit: ClassificationEdit,
): readonly string[] {
  const c = unit.classification;
  return [
    ...(edit.difficulty === c.difficulty ? [] : [`Difficulty: ${edit.difficulty}`]),
    ...(sameTags(edit.tags, c.tags) ? [] : [`Tags: ${edit.tags.join(", ") || "none"}`]),
    ...(edit.buildMode === c.buildMode ? [] : [`Build mode: ${edit.buildMode}`]),
  ];
}
