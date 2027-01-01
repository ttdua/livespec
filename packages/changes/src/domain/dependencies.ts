import type { ChangeId } from "@livespec/contracts";
import type { Change, PhasePosition, TimelineStep } from "./change.ts";

const isMerged = ({ state }: Change): boolean =>
  state.stage === "closed" && state.outcome.kind === "merged";

/** The dependencies of `change` that are not merged changes of `stored`, unknown ones included. */
export function unmergedOf(change: Change, stored: readonly Change[]): readonly ChangeId[] {
  const merged = new Set(stored.filter(isMerged).map((c) => c.id));
  return change.dependsOn.filter((id) => !merged.has(id));
}

/** Whether `step` records that the change waited for a dependency in that phase iteration. */
export const isWaitIn = (step: TimelineStep, phase: PhasePosition): boolean =>
  step.kind === "dependency-wait" &&
  step.phaseId === phase.phaseId &&
  step.iteration === phase.iteration;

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
