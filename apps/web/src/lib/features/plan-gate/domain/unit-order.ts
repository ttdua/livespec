import type { PlanUnitView } from "./types.ts";

export type OrderedUnit = Readonly<{ name: string; after: readonly string[] }>;

type Units = ReadonlyMap<string, PlanUnitView>;

/** The longest path to each unit by name; a unit already on the path is not followed again. */
function depths(units: Units): ReadonlyMap<string, number> {
  const known = new Map<string, number>();
  const path = new Set<string>();
  const depth = (name: string): number => {
    const found = known.get(name);
    if (found !== undefined) return found;
    path.add(name);
    let below = -1;
    for (const dependency of units.get(name)?.after ?? []) {
      if (!path.has(dependency) && units.has(dependency)) {
        below = Math.max(below, depth(dependency));
      }
    }
    path.delete(name);
    known.set(name, below + 1);
    return below + 1;
  };
  for (const name of units.keys()) depth(name);
  return known;
}

/** The units in levels, each after those it depends on; empty when nothing depends on anything. */
export function unitLevels(units: readonly PlanUnitView[]): readonly (readonly OrderedUnit[])[] {
  if (units.every(({ after }) => after.length === 0)) return [];
  const byName = new Map(units.map((unit) => [unit.name, unit]));
  const depthOf = depths(byName);
  const levels = Map.groupBy(units, ({ name }) => depthOf.get(name) ?? 0);
  return [...levels]
    .toSorted(([a], [b]) => a - b)
    .map(([, level]) => level.map(({ name, after }) => ({ name, after })));
}
