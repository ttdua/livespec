import type { DocId } from "@livespec/contracts";
import { assertNever } from "./exhaustive.ts";
import { compareCodePoints } from "./text.ts";
import type { DeltaOp, DocItem, StoredContent } from "./records.ts";

function bySeq(a: DeltaOp, b: DeltaOp): number {
  return a.seq - b.seq;
}

function byKindThenId(a: DocItem, b: DocItem): number {
  return compareCodePoints(a.kind, b.kind) || compareCodePoints(a.id, b.id);
}

function maxDecisionNumber(items: Iterable<DocItem>): number {
  let max = 0;
  for (const i of items) if (i.kind === "decision") max = Math.max(max, i.content.number);
  return max;
}

function present<T>(op: DeltaOp, content: T | null): T {
  if (content === null) throw new Error(`${op.op} op for ${op.itemId} has no content`);
  return content;
}

/** Decision content with its number: a change keeps the stored one, an add takes the next. */
function numbered(op: DeltaOp, content: StoredContent<"decision"> | null, next: () => number) {
  const c = present(op, content);
  if (op.op === "add") return { ...c, number: next() };
  if (c.number === undefined) {
    throw new Error(`decision change op for ${op.itemId} has no stored number`);
  }
  return { ...c, number: c.number };
}

/** The living item an add or change op produces. */
function itemOf(op: DeltaOp, version: number, next: () => number): DocItem {
  const { itemId: id } = op;
  switch (op.kind) {
    case "capability":
      return { id, version, kind: op.kind, content: present(op, op.content) };
    case "requirement":
      return { id, version, kind: op.kind, content: present(op, op.content) };
    case "product":
      return { id, version, kind: op.kind, content: present(op, op.content) };
    case "constraints":
      return { id, version, kind: op.kind, content: present(op, op.content) };
    case "glossary-term":
      return { id, version, kind: op.kind, content: present(op, op.content) };
    case "decision":
      return { id, version, kind: op.kind, content: numbered(op, op.content, next) };
    default:
      return assertNever(op);
  }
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
  let lastNumber = maxDecisionNumber(items.values());
  const nextNumber = () => (lastNumber += 1);
  const removedCapabilities = new Set<DocId>();

  for (const op of ops.toSorted(bySeq)) {
    const prior = items.get(op.itemId);
    if (op.op !== "add" && prior === undefined) {
      throw new Error(`${op.op} op for ${op.itemId} targets an item that does not exist`);
    }
    if (op.op === "remove") {
      items.delete(op.itemId);
      if (op.kind === "capability") removedCapabilities.add(op.itemId);
    } else {
      items.set(op.itemId, itemOf(op, prior?.version ?? 0, nextNumber));
    }
  }

  return [...items.values()]
    .filter((i) => i.kind !== "requirement" || !removedCapabilities.has(i.content.capabilityId))
    .toSorted(byKindThenId);
}
