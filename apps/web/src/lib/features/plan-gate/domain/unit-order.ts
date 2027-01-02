import type { PlanUnitView } from "./types.ts";

export type OrderedUnit = Readonly<{ name: string; after: readonly string[] }>;

type Units = ReadonlyMap<string, PlanUnitView>;

/** The longest path to `name`; a unit already on the path is not followed again. */
function depth(units: Units, name: string, path: ReadonlySet<string>): number {
  const seen = new Set([...path, name]);
  const below = (units.get(name)?.after ?? []).map((dependency) =>
    seen.has(dependency) || !units.has(dependency) ? -1 : depth(units, dependency, seen),
  );
  return Math.max(-1, ...below) + 1;
}

/** The units in levels, each after those it depends on; empty when nothing depends on anything. */
export function unitLevels(units: readonly PlanUnitView[]): readonly (readonly OrderedUnit[])[] {
  if (units.every(({ after }) => after.length === 0)) return [];
  const byName = new Map(units.map((unit) => [unit.name, unit]));
  const levels = Map.groupBy(units, ({ name }) => depth(byName, name, new Set()));
  return [...levels]
    .toSorted(([a], [b]) => a - b)
    .map(([, level]) => level.map(({ name, after }) => ({ name, after })));
}
