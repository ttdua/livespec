import type { DocId } from "@livespec/contracts";
import { compareCodePoints } from "./text.ts";
import type { DecisionContent, DeltaOp, DocItem, StoredContent } from "./records.ts";

function bySeq(a: DeltaOp, b: DeltaOp): number {
  return a.seq - b.seq;
}

function byKindThenId(a: DocItem, b: DocItem): number {
  return compareCodePoints(a.kind, b.kind) || compareCodePoints(a.id, b.id);
}

function item(id: DocId, kind: DocItem["kind"], version: number, content: unknown): DocItem {
  return { id, kind, version, content } as DocItem;
}

function maxDecisionNumber(items: Iterable<DocItem>): number {
  let max = 0;
  for (const i of items) if (i.kind === "decision") max = Math.max(max, i.content.number);
  return max;
}

function withNumber(op: DeltaOp, number: number): DecisionContent {
  const c = op.content as StoredContent<"decision">;
  return { ...c, number };
}

function changedDecision(op: DeltaOp): DecisionContent {
  const c = op.content as StoredContent<"decision">;
  if (c.number === undefined) {
    throw new Error(`decision change op for ${op.itemId} has no stored number`);
  }
  return withNumber(op, c.number);
}

/**
 * Living docs with a delta applied: pending adds get version 0 and decision
 * numbers (max + 1 in `seq` order); a removed capability drops its requirements.
 * Pure and independent of input order; output is sorted by kind, then id.
 */
export function applyDelta(
  living: readonly DocItem[],
  ops: readonly DeltaOp[],
): readonly DocItem[] {
  const items = new Map<DocId, DocItem>(living.map((i) => [i.id, i]));
  let nextNumber = maxDecisionNumber(items.values());
  const removedCapabilities = new Set<DocId>();

  for (const op of [...ops].sort(bySeq)) {
    const prior = items.get(op.itemId);
    if (op.op !== "add" && prior === undefined) {
      throw new Error(`${op.op} op for ${op.itemId} targets an item that does not exist`);
    }
    if (op.op === "remove") {
      items.delete(op.itemId);
      if (op.kind === "capability") removedCapabilities.add(op.itemId);
    } else if (op.kind === "decision") {
      const content = op.op === "add" ? withNumber(op, (nextNumber += 1)) : changedDecision(op);
      items.set(op.itemId, item(op.itemId, "decision", prior?.version ?? 0, content));
    } else {
      items.set(op.itemId, item(op.itemId, op.kind, prior?.version ?? 0, op.content));
    }
  }

  return [...items.values()]
    .filter((i) => i.kind !== "requirement" || !removedCapabilities.has(i.content.capabilityId))
    .sort(byKindThenId);
}
