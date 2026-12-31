import type { ChangeId } from "@livespec/contracts";
import type { ProposalEdit } from "@livespec/shapings/proposal";
import { dependencyKey, type Dependency } from "./proposal-edits.ts";

export type GraphNode = Readonly<{
  key: string;
  name: string;
  /** The names of the changes it depends on. */
  after: readonly string[];
}>;

type Edits = readonly ProposalEdit[];

/** The longest path to `index`; a change already on the path is not followed again. */
function depth(edits: Edits, index: number, path: ReadonlySet<number>): number {
  const seen = new Set([...path, index]);
  const below = (edits[index]?.dependsOn ?? []).map((dependency) => {
    if ("change" in dependency) return 0;
    return seen.has(dependency.proposed) ? -1 : depth(edits, dependency.proposed, seen);
  });
  return Math.max(-1, ...below) + 1;
}

/**
 * The changes in levels, each after those it depends on; empty when nothing depends on anything.
 */
export function dependencyGraph(
  edits: Edits,
  proposedName: (index: number) => string,
  changeName: (id: ChangeId) => string,
): readonly (readonly GraphNode[])[] {
  const dependencies = edits.flatMap((edit) => edit.dependsOn);
  if (dependencies.length === 0) return [];
  const nameOf = (d: Dependency) =>
    "change" in d ? changeName(d.change) : proposedName(d.proposed);
  const existing = new Map(
    dependencies.flatMap((d) => ("change" in d ? [[dependencyKey(d), d.change] as const] : [])),
  );
  const nodes = [
    ...[...existing].map(([key, id]) => ({ level: 0, key, name: changeName(id), after: [] })),
    ...edits.map((edit, i) => ({
      level: depth(edits, i, new Set()),
      key: dependencyKey({ proposed: i }),
      name: proposedName(i),
      after: edit.dependsOn.map(nameOf),
    })),
  ];
  return [...new Set(nodes.map(({ level }) => level))]
    .toSorted((a, b) => a - b)
    .map((level) =>
      nodes
        .filter((node) => node.level === level)
        .map(({ key, name, after }) => ({ key, name, after })),
    );
}
