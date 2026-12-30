import { ok, type DomainError, type Result } from "@livespec/contracts";
import { decideAuthoring } from "./authoring.ts";
import {
  DOCUMENT_FIELDS,
  type Change,
  type ChangeDocument,
  type ChangeDocumentFields,
  type ChangeErrorCode,
} from "./change.ts";
import { makeEvent, makeStep, refuse, type Facts, type Outcome } from "./decision.ts";

export type DocumentWrite = Pick<Outcome, "steps" | "events"> &
  Readonly<{
    /** The document after the write. */
    document: ChangeDocument;
    /** Whether a field changed, so the document has to be stored. */
    changed: boolean;
  }>;

export type DocumentWriteInput = Readonly<{
  current: ChangeDocument | undefined;
  fields: ChangeDocumentFields;
  gateApproved: boolean;
}>;

/**
 * Writes the given fields over the current document and keeps the others. Refused with
 * `invalid-document` without a field or with a blank one, otherwise as `decideAuthoring`. A write
 * that changes no field keeps the document and records nothing.
 */
export function decideWriteDocument(
  change: Change,
  { current, fields, gateApproved }: DocumentWriteInput,
  f: Facts,
): Result<DocumentWrite, DomainError<ChangeErrorCode>> {
  const given = DOCUMENT_FIELDS.filter((field) => fields[field] !== undefined);
  if (given.length === 0 || given.some((field) => fields[field]?.trim() === "")) {
    return refuse("invalid-document", "give at least one field, and no blank one");
  }
  const authoring = decideAuthoring(change, gateApproved);
  if (!authoring.ok) return authoring;
  if (current !== undefined && given.every((field) => current[field] === fields[field])) {
    return ok({ document: current, changed: false, steps: [], events: [] });
  }
  const { phaseId, kind, iteration } = authoring.value.phase;
  const written = {
    ...current,
    ...Object.fromEntries(given.map((field) => [field, fields[field]])),
    changeId: change.id,
    version: (current?.version ?? 0) + 1,
    updatedAt: f.now,
  };
  return ok({
    document: written,
    changed: true,
    steps: [
      makeStep(change, "document-written", f, {
        phaseId,
        phaseKind: kind,
        iteration,
        detail: given.join(","),
      }),
    ],
    events: [
      makeEvent(f, change, "change.step-recorded", {
        changeId: change.id,
        step: "document-written",
      }),
    ],
  });
}
