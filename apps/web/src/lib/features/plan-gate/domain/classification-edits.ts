import {
  BUILD_MODES,
  CAPABILITY_TAGS,
  DIFFICULTIES,
  type BuildMode,
  type CapabilityTag,
  type Difficulty,
} from "@livespec/contracts";
import { editLines, type ClassificationEdit } from "@livespec/units/edits";
import * as v from "valibot";
import type { ShownContent } from "#lib/features/requests/domain.ts";
import type { PlanUnitView, Proposer } from "./types.ts";

type Report = Pick<Extract<ShownContent, { state: "shown" }>, "approval" | "changesComments">;

type Change = Partial<Omit<ClassificationEdit, "unit">>;

/**
 * What the user did to one unit: the fields they changed, and the tags they added or removed
 * against the unit as the plan had it. An inferred tag is never removed.
 */
export type DraftEdit = Readonly<{
  unit: string;
  difficulty?: Difficulty | undefined;
  buildMode?: BuildMode | undefined;
  added?: readonly CapabilityTag[] | undefined;
  removed?: readonly CapabilityTag[] | undefined;
}>;

const draftShape = v.strictObject({
  unit: v.string(),
  difficulty: v.optional(v.picklist(DIFFICULTIES)),
  buildMode: v.optional(v.picklist(BUILD_MODES)),
  added: v.optional(v.array(v.picklist(CAPABILITY_TAGS))),
  removed: v.optional(v.array(v.picklist(CAPABILITY_TAGS))),
});

const withInferred = (tags: readonly CapabilityTag[], { inferred }: PlanUnitView) => [
  ...new Set([...tags, ...inferred]),
];

/** The draft entry of `unit`; `undefined` without an entry of a known shape. */
function entryOf(stored: unknown, unit: PlanUnitView): DraftEdit | undefined {
  if (!Array.isArray(stored)) return undefined;
  for (const entry of stored) {
    const read = v.safeParse(draftShape, entry);
    if (read.success && read.output.unit === unit.id) return read.output;
  }
  return undefined;
}

/** The unit as it is now with the user's entry over it. */
function applied(unit: PlanUnitView, entry: DraftEdit | undefined): ClassificationEdit {
  const removed = entry?.removed ?? [];
  const tags = [...unit.tags.filter((tag) => !removed.includes(tag)), ...(entry?.added ?? [])];
  return {
    unit: unit.id,
    difficulty: entry?.difficulty ?? unit.difficulty,
    tags: withInferred(tags, unit),
    buildMode: entry?.buildMode ?? unit.buildMode,
  };
}

/**
 * The values of `unit` as it is now with the user's edit of it. The tags that follow from the
 * files are always among them.
 */
export function editOf(stored: unknown, unit: PlanUnitView): ClassificationEdit {
  return applied(unit, entryOf(stored, unit));
}

/** Who proposed the build mode `edit` shows for `unit`. */
export const proposerOf = (
  { buildMode, proposedBy }: PlanUnitView,
  edit: ClassificationEdit,
): Proposer => (edit.buildMode === buildMode ? proposedBy : "user");

/** What differs between `edit` and `unit` as it is now; `undefined` when nothing does. */
function draftOf(unit: PlanUnitView, edit: ClassificationEdit): DraftEdit | undefined {
  const have = withInferred(unit.tags, unit);
  const tags = withInferred(edit.tags, unit);
  const added = tags.filter((tag) => !have.includes(tag));
  const removed = have.filter((tag) => !tags.includes(tag));
  const fields = {
    ...(edit.difficulty === unit.difficulty ? {} : { difficulty: edit.difficulty }),
    ...(edit.buildMode === unit.buildMode ? {} : { buildMode: edit.buildMode }),
    ...(added.length === 0 ? {} : { added }),
    ...(removed.length === 0 ? {} : { removed }),
  };
  return Object.keys(fields).length === 0 ? undefined : { unit: unit.id, ...fields };
}

function linesOf(unit: PlanUnitView, edit: ClassificationEdit): readonly string[] {
  const { name, difficulty, tags, buildMode, proposedBy } = unit;
  const classification = { difficulty, tags, buildMode, buildModeBy: proposedBy };
  return editLines({ name, classification }, edit);
}

/** The user's edits that change something, of the shown units only. */
const changed = (units: readonly PlanUnitView[], stored: unknown) =>
  units.flatMap((unit) => {
    if (entryOf(stored, unit) === undefined) return [];
    const edit = editOf(stored, unit);
    const lines = linesOf(unit, edit);
    return lines.length === 0 ? [] : [{ unit, edit, lines }];
  });

/** The draft to keep after `unit` got `change`; `undefined` when nothing differs from the plan. */
export function withEdit(
  units: readonly PlanUnitView[],
  stored: unknown,
  unit: PlanUnitView,
  change: Change,
): readonly DraftEdit[] | undefined {
  const next = { ...editOf(stored, unit), ...change };
  const kept = units.flatMap((other) => {
    const draft = draftOf(other, other.id === unit.id ? next : editOf(stored, other));
    return draft ? [draft] : [];
  });
  return kept.length === 0 ? undefined : kept;
}

/**
 * What an answer takes from the edits: the proposal of an approval, `""` when nothing changed, or
 * why it cannot be given, and the comments of Request changes.
 */
export function reportOf(
  units: readonly PlanUnitView[],
  stored: unknown,
  blocked: string | undefined,
): Report {
  const edits = changed(units, stored);
  const proposal = edits.length === 0 ? "" : JSON.stringify(edits.map(({ edit }) => edit));
  return {
    approval: blocked === undefined ? { proposal } : { blocked },
    changesComments: edits.flatMap(({ unit, lines }) =>
      lines.map((text) => ({ target: unit.target, label: unit.name, text })),
    ),
  };
}
