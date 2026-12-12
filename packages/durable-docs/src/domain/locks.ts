import type { ChangeId, DocId } from "@livespec/contracts";
import { assertNever } from "./exhaustive.ts";
import { capabilityIdOf, capabilityNameOf } from "./content.ts";
import type { DeltaOp, DocItem, SpecLock } from "./records.ts";
import { compareCodePoints } from "./text.ts";

export type WantedLock = Omit<SpecLock, "changeId">;

function livingItem(living: readonly DocItem[], id: DocId): DocItem | undefined {
  return living.find((i) => i.id === id);
}

function requirementLock(op: DeltaOp, living: readonly DocItem[]): WantedLock {
  const existing = livingItem(living, op.itemId);
  const capabilityId =
    capabilityIdOf(op.content) ??
    (existing?.kind === "requirement" ? existing.content.capabilityId : null);
  return { projectId: op.projectId, key: op.itemId, scope: "item", capabilityId };
}

function capabilityScope(op: DeltaOp, living: readonly DocItem[]): "item" | "capability" {
  if (op.op === "remove") return "capability";
  if (op.op === "add") return "item";
  const existing = livingItem(living, op.itemId);
  const name = capabilityNameOf(op.content);
  return existing?.kind === "capability" && name !== undefined && name !== existing.content.name
    ? "capability"
    : "item";
}

function lockOf(op: DeltaOp, living: readonly DocItem[]): WantedLock {
  const base = { projectId: op.projectId, scope: "item" as const, capabilityId: null };
  switch (op.kind) {
    case "requirement":
      return requirementLock(op, living);
    case "capability":
      return {
        ...base,
        key: op.itemId,
        scope: capabilityScope(op, living),
        capabilityId: op.itemId,
      };
    case "product":
    case "constraints":
      return { ...base, key: op.kind };
    case "glossary-term":
    case "decision":
      return { ...base, key: op.itemId };
    default:
      return assertNever(op);
  }
}

export function locksFor(op: DeltaOp, living: readonly DocItem[]): readonly WantedLock[] {
  return [lockOf(op, living)];
}

function collides(held: SpecLock, wanted: WantedLock): boolean {
  if (held.key === wanted.key && held.scope === wanted.scope) return true;
  const sameCapability = held.capabilityId !== null && held.capabilityId === wanted.capabilityId;
  return sameCapability && (held.scope === "capability" || wanted.scope === "capability");
}

export function lockHolder(
  held: readonly SpecLock[],
  wanted: readonly WantedLock[],
  changeId: ChangeId,
): ChangeId | undefined {
  const others = held
    .filter((l) => l.changeId !== changeId)
    .toSorted(
      (a, b) => compareCodePoints(a.changeId, b.changeId) || compareCodePoints(a.key, b.key),
    );
  return others.find((l) => wanted.some((w) => collides(l, w)))?.changeId;
}
