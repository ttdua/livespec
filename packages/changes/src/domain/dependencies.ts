import type { ChangeId } from "@livespec/contracts";

/**
 * Returns the cycle that setting `dependsOn` on `changeId` would create, starting
 * at `changeId`, or undefined when the graph stays acyclic.
 */
export function findCycle(
  changeId: ChangeId,
  dependsOn: readonly ChangeId[],
  graph: ReadonlyMap<ChangeId, readonly ChangeId[]>,
): readonly ChangeId[] | undefined {
  const visited = new Set<ChangeId>();
  // `trail` ends with `changeId` when a cycle is found.
  const walk = (node: ChangeId, trail: readonly ChangeId[]): readonly ChangeId[] | undefined => {
    if (node === changeId) return trail;
    if (visited.has(node)) return undefined;
    visited.add(node);
    for (const next of graph.get(node) ?? []) {
      const found = walk(next, [...trail, next]);
      if (found) return found;
    }
    return undefined;
  };
  for (const first of dependsOn) {
    const trail = walk(first, [first]);
    if (trail) return [changeId, ...trail.slice(0, -1)];
  }
  return undefined;
}
