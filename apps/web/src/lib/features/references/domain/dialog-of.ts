import { idOf, type ProjectId } from "@livespec/contracts";
import type { Reference } from "@livespec/references";
import { formatSpecDialogId } from "#lib/features/specs/domain/spec-dialog-id.ts";
import type { DialogRef } from "#lib/features/dialogs/domain.ts";
import { DOCUMENT_TYPES } from "./reference-of.ts";

const SAME_NAME = ["request", "change", "shaping", "unit", "session"];

function specDialog(kind: string, projectId: ProjectId, docId: string): DialogRef {
  return { kind, id: formatSpecDialogId(projectId, idOf("doc", docId)) };
}

function mapped(ref: Reference, projectId: ProjectId): DialogRef | undefined {
  if (SAME_NAME.includes(ref.kind)) return { kind: ref.kind, id: ref.id };
  if (ref.kind === "requirement") return specDialog("spec-requirement", projectId, ref.id);
  if (ref.kind === "capability") return specDialog("spec-capability", projectId, ref.id);
  if (ref.kind !== "document") return undefined;
  const at = ref.id.indexOf(":");
  const type = ref.id.slice(0, at);
  const kind = Object.entries(DOCUMENT_TYPES).find(([, t]) => t === type)?.[0];
  return at < 0 || kind === undefined
    ? undefined
    : specDialog(kind, projectId, ref.id.slice(at + 1));
}

/** The dialog a reference opens; `undefined` when it has none or the dialog kind is not registered. */
export function dialogOf(
  ref: Reference,
  projectId: ProjectId,
  has: (kind: string) => boolean,
): DialogRef | undefined {
  const dialog = mapped(ref, projectId);
  return dialog !== undefined && has(dialog.kind) ? dialog : undefined;
}
