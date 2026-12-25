import type { Reference } from "@livespec/references";
import { parseSpecDialogId } from "#lib/features/specs/domain/spec-dialog-id.ts";
import type { DialogRef } from "#lib/features/dialogs/domain.ts";

/** Until items are indexed with versions, a chip made from a dialog references version 1. */
const FIRST_VERSION = 1;

/** Document references carry the document type before the doc id: `<type>:<docId>`. */
export const DOCUMENT_TYPES = {
  "spec-product": "product",
  "spec-constraints": "constraints",
  "spec-decision": "decision",
  "spec-term": "term",
} as const;

const DIRECT_KINDS = ["request", "change", "shaping", "unit"] as const;

/** The reference of the item a dialog shows; `undefined` for a kind without one. */
export function referenceOf(ref: DialogRef): Reference | undefined {
  const direct = DIRECT_KINDS.find((k) => k === ref.kind);
  if (direct !== undefined) return { kind: direct, id: ref.id, version: FIRST_VERSION };
  const spec = parseSpecDialogId(ref.id);
  if (spec === null) return undefined;
  if (ref.kind === "spec-requirement" || ref.kind === "spec-capability") {
    const kind = ref.kind === "spec-requirement" ? "requirement" : "capability";
    return { kind, id: spec.docId, version: FIRST_VERSION };
  }
  const type = Object.entries(DOCUMENT_TYPES).find(([k]) => k === ref.kind)?.[1];
  if (type === undefined) return undefined;
  return { kind: "document", id: `${type}:${spec.docId}`, version: FIRST_VERSION };
}
