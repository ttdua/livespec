import { isRecord } from "@livespec/contracts";
import { editLines, parseEdits, type ClassificationEdit } from "@livespec/units/edits";
import type { ShownContent } from "#lib/features/requests/domain.ts";
import type { PlanUnitView, Proposer } from "./types.ts";

type Report = Pick<Extract<ShownContent, { state: "shown" }>, "approval" | "changesComments">;

type Fields = Partial<Omit<ClassificationEdit, "unit">>;

/** What the draft keeps of one unit: only the fields the user changed. */
export type DraftEdit = Fields & Pick<ClassificationEdit, "unit">;

const ownEdit = ({ id, difficulty, tags, buildMode }: PlanUnitView): ClassificationEdit => ({
  unit: id,
  difficulty,
  tags,
  buildMode,
});

const withInferred = (tags: ClassificationEdit["tags"], { inferred }: PlanUnitView) => [
  ...new Set([...tags, ...inferred]),
];

/**
 * The values of `unit` with the stored entry of it over them; `undefined` without an entry of a
 * known shape.
 */
function storedEdit(stored: unknown, unit: PlanUnitView): ClassificationEdit | undefined {
  if (!Array.isArray(stored)) return undefined;
  for (const entry of stored) {
    if (!isRecord(entry) || entry["unit"] !== unit.id) continue;
    const read = parseEdits([{ ...ownEdit(unit), ...entry }]);
    if (read.ok) return read.value[0];
  }
  return undefined;
}

/**
 * The values of `unit` as it is now with the user's edit of it. The tags that follow from the
 * files are always among them.
 */
export function editOf(stored: unknown, unit: PlanUnitView): ClassificationEdit {
  const edit = storedEdit(stored, unit) ?? ownEdit(unit);
  return { ...edit, tags: withInferred(edit.tags, unit) };
}

/** Who proposed the build mode `edit` shows for `unit`. */
export const proposerOf = (
  { buildMode, proposedBy }: PlanUnitView,
  edit: ClassificationEdit,
): Proposer => (edit.buildMode === buildMode ? proposedBy : "user");

/** The fields in which `edit` differs from `unit`, without the inferred tags. */
function draftOf(unit: PlanUnitView, edit: ClassificationEdit): DraftEdit | undefined {
  const { difficulty, buildMode } = edit;
  const tags = new Set(withInferred(edit.tags, unit));
  const fields: Fields = {
    ...(difficulty === unit.difficulty ? {} : { difficulty }),
    ...(tags.symmetricDifference(new Set(withInferred(unit.tags, unit))).size === 0
      ? {}
      : { tags: edit.tags.filter((tag) => !unit.inferred.includes(tag)) }),
    ...(buildMode === unit.buildMode ? {} : { buildMode }),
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
    if (storedEdit(stored, unit) === undefined) return [];
    const edit = editOf(stored, unit);
    const lines = linesOf(unit, edit);
    return lines.length === 0 ? [] : [{ unit, edit, lines }];
  });

/** The draft to keep after `unit` got `change`; `undefined` when nothing differs from the plan. */
export function withEdit(
  units: readonly PlanUnitView[],
  stored: unknown,
  unit: PlanUnitView,
  change: Fields,
): readonly DraftEdit[] | undefined {
  const next = { ...editOf(stored, unit), ...change };
  const kept = units.flatMap((other) => {
    const edit = other.id === unit.id ? next : storedEdit(stored, other);
    return (edit && draftOf(other, edit)) ?? [];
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
