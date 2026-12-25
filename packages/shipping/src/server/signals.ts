import type { ChangeId, ProjectId } from "@livespec/contracts";
import { reasonsOf, type ShipReason } from "../domain/reasons.ts";
import { readRepo, type ShippingDeps } from "./deps.ts";

/**
 * The status reasons of the project's changes, from one read of its shipments and one of its
 * changes. A change without a reason is absent.
 */
export async function signals(
  deps: ShippingDeps,
  projectId: ProjectId,
): Promise<ReadonlyMap<ChangeId, readonly ShipReason[]>> {
  const shipments = await readRepo(deps).byProject(projectId);
  const changes = await deps.changes.ofProject(projectId);
  const byId = new Map(changes.map((c) => [c.id, c]));
  const now = deps.clock.now();
  const reasons = new Map<ChangeId, readonly ShipReason[]>();
  for (const s of shipments) {
    const change = byId.get(s.changeId);
    if (change === undefined) continue;
    const found = reasonsOf(s, change.phase?.kind, now);
    if (found.length > 0) reasons.set(s.changeId, found);
  }
  return reasons;
}
