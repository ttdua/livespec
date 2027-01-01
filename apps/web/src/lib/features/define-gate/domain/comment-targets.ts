import type { SpecChanges, SpecEntry } from "./types.ts";

export const requirementTarget = (itemId: string): string => `requirement/${itemId}`;

export const scenarioTarget = (itemId: string, name: string): string =>
  `scenario/${itemId}/${encodeURIComponent(name)}`;

const targetsOf = ({ target, scenarios }: SpecEntry): readonly string[] =>
  [target, ...scenarios.map((card) => card.target)].filter((known) => known !== undefined);

/** The targets of the items a comment can be written on. */
export function commentTargets({ capabilities, others }: SpecChanges): ReadonlySet<string> {
  const requirements = capabilities.flatMap((group) => group.requirements);
  return new Set([...requirements, ...others].flatMap(targetsOf));
}
