import { idOf, type ProjectId } from "@livespec/contracts";
import { parseDocumentReferenceId, requirementOfScenario } from "@livespec/durable-docs/references";
import type { Reference } from "@livespec/references";
import { formatSpecDialogId } from "#lib/features/specs/domain/spec-dialog-id.ts";
import type { DialogRef } from "#lib/features/dialogs/domain.ts";
import { DIALOG_DOCUMENT_TYPES } from "./dialog-document-types.ts";

const SAME_NAME = ["request", "change", "shaping", "unit", "session"];

function specDialog(kind: string, projectId: ProjectId, docId: string): DialogRef {
  return { kind, id: formatSpecDialogId(projectId, idOf("doc", docId)) };
}

function documentDialog(projectId: ProjectId, referenceId: string): DialogRef | undefined {
  const document = parseDocumentReferenceId(referenceId);
  if (document === undefined) return undefined;
  const kind = Object.entries(DIALOG_DOCUMENT_TYPES).find(([, t]) => t === document.type)?.[0];
  return kind === undefined ? undefined : specDialog(kind, projectId, document.itemId);
}

function scenarioDialog(projectId: ProjectId, referenceId: string): DialogRef | undefined {
  const requirementId = requirementOfScenario(referenceId);
  return requirementId === undefined
    ? undefined
    : specDialog("spec-requirement", projectId, requirementId);
}

function mapped(ref: Reference, projectId: ProjectId): DialogRef | undefined {
  if (SAME_NAME.includes(ref.kind)) return { kind: ref.kind, id: ref.id };
  if (ref.kind === "requirement") return specDialog("spec-requirement", projectId, ref.id);
  if (ref.kind === "capability") return specDialog("spec-capability", projectId, ref.id);
  if (ref.kind === "scenario") return scenarioDialog(projectId, ref.id);
  return ref.kind === "document" ? documentDialog(projectId, ref.id) : undefined;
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
