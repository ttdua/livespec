import type { DocId } from "@livespec/contracts";
import type { DeltaOp, DocItem, DocKind } from "@livespec/durable-docs";
import { formatReference, type Reference } from "@livespec/references";
import type { LabelledReference } from "./types.ts";

const DOCUMENT_TYPES = {
  product: "product",
  constraints: "constraints",
  "glossary-term": "term",
  decision: "decision",
} as const satisfies Partial<Record<DocKind, string>>;

function referenceOf(kind: DocKind, id: DocId, version: number): Reference {
  if (kind === "capability" || kind === "requirement") return { kind, id, version };
  return { kind: "document", id: `${DOCUMENT_TYPES[kind]}:${id}`, version };
}

/** The name an item carries; `undefined` for the removal of a named item. */
function titleOf(item: DeltaOp | DocItem): string | undefined {
  if (item.kind === "product") return "Product";
  if (item.kind === "constraints") return "Constraints";
  if (item.kind === "glossary-term") return item.content?.term;
  return item.kind === "decision" ? item.content?.title : item.content?.name;
}

/** Each item of a spec delta with its operation: `Cap per IP (add)`. */
export function specItems(
  delta: readonly DeltaOp[],
  living: readonly DocItem[],
): readonly LabelledReference[] {
  const titles = new Map(living.map((item) => [item.id, titleOf(item)]));
  return delta
    .toSorted((a, b) => a.seq - b.seq)
    .map((op) => {
      const title = titleOf(op) ?? titles.get(op.itemId) ?? "Removed item";
      return {
        label: `${title} (${op.op})`,
        ref: formatReference(referenceOf(op.kind, op.itemId, op.baseVersion ?? 1)),
      };
    });
}
