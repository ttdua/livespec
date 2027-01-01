import type { Change } from "../domain/change.ts";
import { isWaitIn, unmergedOf } from "../domain/dependencies.ts";
import type { MessageCause } from "../domain/messages.ts";
import type { ChangeRepository } from "./ports.ts";

export type Unblocked = Readonly<{ change: Change; cause: MessageCause }>;

/**
 * The started changes that are not paused, recorded a wait in their current phase iteration and
 * have `merged` as their last dependency to be merged. `merged` need not be stored as merged yet.
 */
export async function unblockedBy(
  repo: ChangeRepository,
  merged: Change,
): Promise<readonly Unblocked[]> {
  const stored = await repo.byProject(merged.projectId);
  const changes = stored.map((c) => (c.id === merged.id ? merged : c));
  const waits = await repo.stepsOfKind(merged.projectId, "dependency-wait", { openOnly: true });
  return changes.flatMap((change) => {
    const { state } = change;
    if (state.stage !== "started" || state.paused) return [];
    if (!change.dependsOn.includes(merged.id) || unmergedOf(change, changes).length > 0) return [];
    const { phase } = state;
    if (!waits.some((w) => w.changeId === change.id && isWaitIn(w, phase))) return [];
    const { phaseId, iteration } = phase;
    return [{ change, cause: { kind: "unblocked", merged: merged.id, phaseId, iteration } }];
  });
}
