import { canonicalContract } from "./contract.ts";
import type { NextPlan, UnitsDecision } from "./decision.ts";
import type { Unit, UnitClassification, UnitPlan } from "./unit.ts";

const sameClassification = (a: UnitClassification, b: UnitClassification): boolean =>
  a.difficulty === b.difficulty &&
  a.buildMode === b.buildMode &&
  a.buildModeBy === b.buildModeBy &&
  sameTags(a.tags, b.tags);

/** Whether two tag lists name the same capabilities, in any order. */
export const sameTags = (a: readonly string[], b: readonly string[]): boolean =>
  new Set(a).size === new Set(b).size && a.every((tag) => b.includes(tag));

function versionOf(unit: Unit, stored: Unit | undefined): number {
  if (stored === undefined) return 1;
  const same =
    unit.dropped === stored.dropped &&
    canonicalContract(unit.contract) === canonicalContract(stored.contract) &&
    sameClassification(unit.classification, stored.classification);
  return same ? stored.version : stored.version + 1;
}

/** Ids of the units not dropped that are in `among`, in plan order. */
const orderOf = (units: Iterable<Unit>, among: ReadonlySet<string>): string =>
  [...units]
    .filter((u) => !u.dropped && among.has(u.id))
    .toSorted((a, b) => a.position - b.position)
    .map((u) => u.id)
    .join();

function reordered(stored: readonly Unit[], written: readonly Unit[]): boolean {
  const after = new Map([...stored, ...written].map((u) => [u.id, u]));
  const live = new Set(
    stored.filter((u) => !u.dropped && after.get(u.id)?.dropped === false).map((u) => u.id),
  );
  return orderOf(stored, live) !== orderOf(after.values(), live);
}

/**
 * Numbers what a decision writes against what is stored. A unit gets version 1 when it is new and
 * one more than stored when its contract, classification or dropped state differs. The plan's
 * revision rises, with `at` as its time, when a unit is new or gets a higher version, the order of
 * the units changes or the base moves; a first plan is at revision 1.
 */
export function numberChanges(
  before: { readonly plan?: UnitPlan | undefined; readonly units: readonly Unit[] },
  d: UnitsDecision & { readonly plan: NextPlan },
  at: Date,
): { readonly plan: UnitPlan; readonly units: readonly Unit[] } {
  const stored = new Map(before.units.map((u) => [u.id, u]));
  const units = d.units.map((u): Unit => ({ ...u, version: versionOf(u, stored.get(u.id)) }));
  const old = before.plan;
  if (old === undefined) return { plan: { ...d.plan, revision: 1, revisedAt: at }, units };
  const revised =
    units.some((u) => u.version !== stored.get(u.id)?.version) ||
    d.plan.baseSha !== old.baseSha ||
    reordered(before.units, units);
  const plan = {
    ...d.plan,
    revision: revised ? old.revision + 1 : old.revision,
    revisedAt: revised ? at : old.revisedAt,
  };
  return { plan, units };
}
