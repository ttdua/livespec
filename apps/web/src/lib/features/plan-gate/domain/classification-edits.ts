import { editLines, parseEdits, type ClassificationEdit } from "@livespec/units/edits";
import type { ShownContent } from "#lib/features/requests/domain.ts";
import type { PlanUnitView } from "./types.ts";

type Report = Pick<Extract<ShownContent, { state: "shown" }>, "approval" | "changesComments">;

/** The stored entry of `unit`; `undefined` without one of a known shape. */
function storedEdit(stored: unknown, unit: PlanUnitView): ClassificationEdit | undefined {
  if (!Array.isArray(stored)) return undefined;
  for (const entry of stored) {
    const read = parseEdits([entry]);
    const edit = read.ok ? read.value[0] : undefined;
    if (edit?.unit === unit.id) return edit;
  }
  return undefined;
}

const ownEdit = ({ id, difficulty, tags, buildMode }: PlanUnitView): ClassificationEdit => ({
  unit: id,
  difficulty,
  tags,
  buildMode,
});

/**
 * The values of `unit` with the stored edit of it. The tags that follow from the files are always
 * among them, also for an edit older than the files.
 */
export function editOf(stored: unknown, unit: PlanUnitView): ClassificationEdit {
  const edit = storedEdit(stored, unit) ?? ownEdit(unit);
  return { ...edit, tags: [...new Set([...edit.tags, ...unit.inferred])] };
}

function linesOf(unit: PlanUnitView, edit: ClassificationEdit): readonly string[] {
  const { name, difficulty, tags, buildMode, proposedBy } = unit;
  const classification = { difficulty, tags, buildMode, buildModeBy: proposedBy };
  return editLines({ name, classification }, edit);
}

/** The edits that change something, of the shown units only. */
const changed = (units: readonly PlanUnitView[], stored: unknown) =>
  units.flatMap((unit) => {
    const edit = editOf(stored, unit);
    const lines = linesOf(unit, edit);
    return lines.length === 0 ? [] : [{ unit, edit, lines }];
  });

/** The edits to keep after `unit` got `change`; `undefined` when nothing differs from the plan. */
export function withEdit(
  units: readonly PlanUnitView[],
  stored: unknown,
  unit: PlanUnitView,
  change: Partial<Omit<ClassificationEdit, "unit">>,
): readonly ClassificationEdit[] | undefined {
  const next = { ...editOf(stored, unit), ...change };
  const others = changed(units, stored).map(({ edit }) => edit);
  const edits = [...others.filter((edit) => edit.unit !== unit.id), next];
  const kept = changed(units, edits).map(({ edit }) => edit);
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
    changesComments: edits.map(({ unit, lines }) => ({
      target: unit.target,
      label: unit.name,
      text: lines.join("\n"),
    })),
  };
}
