import type { DocId } from "@livespec/contracts";
import type { DeltaOp, DocItem, DocKind } from "@livespec/durable-docs";
import { formatReference, type Reference } from "@livespec/references";
import { DOCUMENT_TYPES } from "#lib/features/references/domain.ts";
import type { LabelledReference } from "./types.ts";

function referenceOf(kind: DocKind, id: DocId, version: number): Reference {
  if (kind === "capability" || kind === "requirement") return { kind, id, version };
  const specKind: keyof typeof DOCUMENT_TYPES =
    kind === "glossary-term" ? "spec-term" : `spec-${kind}`;
  return { kind: "document", id: `${DOCUMENT_TYPES[specKind]}:${id}`, version };
}

/** The name an item carries; `undefined` for the removal of a named item. */
function titleOf(item: DeltaOp | DocItem): string | undefined {
  if (item.kind === "product") return "Product";
  if (item.kind === "constraints") return "Constraints";
  if (item.kind === "glossary-term") return item.content?.term;
  return item.kind === "decision" ? item.content?.title : item.content?.name;
}

/**
 * Each item of a spec delta with its kind in words and its operation: `Cap per IP (add)`. One
 * that is not living has no reference.
 */
export function specItems(
  delta: readonly DeltaOp[],
  living: readonly DocItem[],
): readonly LabelledReference[] {
  const titles = new Map(living.map((item) => [item.id, titleOf(item)]));
  return delta
    .toSorted((a, b) => a.seq - b.seq)
    .map((op) => {
      const title = titleOf(op) ?? titles.get(op.itemId) ?? "Removed item";
      const item = { label: `${title} (${op.op})`, itemKind: op.kind.replace("-", " ") };
      if (!titles.has(op.itemId)) return item;
      const ref = formatReference(referenceOf(op.kind, op.itemId, op.baseVersion ?? 1));
      return { ...item, ref };
    });
}
