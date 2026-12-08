import type { DocId } from "@livespec/contracts";
import type { Conflict, DeltaOp, RequirementBase } from "./records.ts";
import { compareCodePoints } from "./text.ts";

export type CurrentVersions = {
  /** Latest version, removed items included. */
  version(itemId: DocId): number | undefined;
  /** Living requirements of a capability. */
  requirementsOf(capabilityId: DocId): readonly RequirementBase[];
};

function latest(current: CurrentVersions, itemId: DocId): number {
  const v = current.version(itemId);
  if (v === undefined) throw new Error(`no current version for ${itemId}`);
  return v;
}

function staleBase(op: DeltaOp, current: CurrentVersions): readonly Conflict[] {
  if (op.op === "add" || op.baseVersion === null) return [];
  const currentVersion = latest(current, op.itemId);
  return currentVersion === op.baseVersion
    ? []
    : [{ itemId: op.itemId, kind: op.kind, baseVersion: op.baseVersion, currentVersion }];
}

function requirementConflict(itemId: DocId, baseVersion: number, currentVersion: number): Conflict {
  return { itemId, kind: "requirement", baseVersion, currentVersion };
}

function staleRequirements(op: DeltaOp, current: CurrentVersions): readonly Conflict[] {
  if (op.kind !== "capability" || op.op !== "remove" || op.requirementBases === null) return [];
  const bases = new Map(op.requirementBases.map((b) => [b.itemId, b.version]));
  const out: Conflict[] = [];
  for (const living of current.requirementsOf(op.itemId)) {
    const base = bases.get(living.itemId) ?? 0;
    if (base !== living.version) out.push(requirementConflict(living.itemId, base, living.version));
  }
  const livingIds = new Set(current.requirementsOf(op.itemId).map((r) => r.itemId));
  for (const [itemId, base] of bases) {
    if (livingIds.has(itemId)) continue;
    out.push(requirementConflict(itemId, base, latest(current, itemId)));
  }
  return out;
}

export function findConflicts(
  ops: readonly DeltaOp[],
  current: CurrentVersions,
): readonly Conflict[] {
  const byItem = new Map<DocId, Conflict>();
  for (const op of ops) {
    for (const c of [...staleBase(op, current), ...staleRequirements(op, current)]) {
      byItem.set(c.itemId, c);
    }
  }
  return [...byItem.values()].toSorted((a, b) => compareCodePoints(a.itemId, b.itemId));
}
