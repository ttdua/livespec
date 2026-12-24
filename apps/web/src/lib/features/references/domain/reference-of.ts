import { documentReferenceId } from "@livespec/durable-docs/references";
import type { Reference } from "@livespec/references";
import { parseSpecDialogId } from "#lib/features/specs/domain/spec-dialog-id.ts";
import type { DialogRef } from "#lib/features/dialogs/domain.ts";
import { DIALOG_DOCUMENT_TYPES } from "./dialog-document-types.ts";

/** The version of kinds without a dialog version, and of a spec dialog that shows none. */
const FIRST_VERSION = 1;

const DIRECT_KINDS = ["request", "change", "shaping", "unit"] as const;

/**
 * The reference of the item a dialog shows; `undefined` for a kind without one. `version` is the
 * item version the dialog shows; only spec kinds use it, other kinds reference version 1.
 */
export function referenceOf(ref: DialogRef, version = FIRST_VERSION): Reference | undefined {
  const direct = DIRECT_KINDS.find((k) => k === ref.kind);
  if (direct !== undefined) return { kind: direct, id: ref.id, version: FIRST_VERSION };
  const spec = parseSpecDialogId(ref.id);
  if (spec === null) return undefined;
  if (ref.kind === "spec-requirement" || ref.kind === "spec-capability") {
    const kind = ref.kind === "spec-requirement" ? "requirement" : "capability";
    return { kind, id: spec.docId, version };
  }
  const type = Object.entries(DIALOG_DOCUMENT_TYPES).find(([k]) => k === ref.kind)?.[1];
  if (type === undefined) return undefined;
  return { kind: "document", id: documentReferenceId(type, spec.docId), version };
}
