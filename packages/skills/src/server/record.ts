import type {
  DeliveryItem,
  DeliveryRecord,
  DeliveryWarning,
  ItemOutcome,
  ItemReason,
  PrepareRequest,
  ResolvedSet,
} from "../domain/values.ts";

export type ItemResult = Readonly<{
  name: string;
  path: string | null;
  outcome: ItemOutcome;
  reason: ItemReason | null;
}>;

/** Items in set order, then the shadowed shared skills as not delivered. */
export function itemsFor(set: ResolvedSet, results: readonly ItemResult[]): DeliveryItem[] {
  const byName = new Map(results.map((r) => [r.name, r]));
  const delivered = set.skills.map((c, position): DeliveryItem => {
    const r = byName.get(c.name);
    return {
      position,
      name: c.name,
      kind: c.kind,
      version: c.version,
      contentHash: c.contentHash,
      path: r?.path ?? null,
      outcome: r?.outcome ?? "not-delivered",
      reason: r?.reason ?? null,
    };
  });
  const shadowed = set.shadowed.map((c, i): DeliveryItem => ({
    position: set.skills.length + i,
    name: c.name,
    kind: c.kind,
    version: c.version,
    contentHash: c.contentHash,
    path: null,
    outcome: "not-delivered",
    reason: "shadowed-by-pack",
  }));
  return [...delivered, ...shadowed];
}

export function buildRecord(
  req: PrepareRequest,
  items: readonly DeliveryItem[],
  warnings: readonly DeliveryWarning[],
  at: Date,
): DeliveryRecord {
  return {
    sessionId: req.sessionId,
    projectId: req.projectId,
    agentId: req.agentId,
    role: req.role,
    phaseKind: req.phaseKind ?? null,
    packVersionId: req.pack?.versionId ?? null,
    method: req.delivery,
    worktreeDir: req.worktreeDir ?? null,
    createdAt: at,
    items,
    warnings,
  };
}
