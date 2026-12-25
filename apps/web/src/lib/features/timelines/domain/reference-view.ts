import { parseId } from "@livespec/contracts";
import { parseReference, type Reference, type ReferenceKind } from "@livespec/references";
import type { DialogRef } from "#lib/features/dialogs/domain.ts";
import { dialogOf } from "#lib/features/references/domain.ts";
import type { LabelledReference } from "./types.ts";

/** Kinds shown as a chip that the reference index resolves. */
const CHIP_KINDS: ReadonlySet<ReferenceKind> = new Set([
  "change",
  "shaping",
  "unit",
  "request",
  "finding",
  "session",
]);

const FORGE: ReadonlySet<ReferenceKind> = new Set(["issue", "pull-request"]);

export type ReferenceView = Readonly<
  | { kind: "chip" | "forge-chip"; reference: Reference }
  | { kind: "dialog"; itemKind: string; ref: DialogRef }
  | { kind: "text"; itemKind?: string }
>;

/**
 * How a labelled item is shown: a resolved chip, a button that opens the dialog of a living spec
 * item under the label given here, or its label as text. A button and a text name the
 * item's `itemKind`; a button of an item without one names the kind of its reference. `has` tells
 * the registered kinds.
 */
export function referenceView(
  projectId: string,
  { ref, itemKind }: LabelledReference,
  has: (kind: string) => boolean,
): ReferenceView {
  const text: ReferenceView = { kind: "text", ...(itemKind === undefined ? {} : { itemKind }) };
  const parsed = parseReference(ref ?? "");
  if (!parsed.ok) return text;
  const reference = parsed.value;
  if (FORGE.has(reference.kind)) return { kind: "forge-chip", reference };
  if (CHIP_KINDS.has(reference.kind)) return { kind: "chip", reference };
  const project = parseId("project", projectId);
  const dialog = project.ok ? dialogOf(reference, project.value, has) : undefined;
  return dialog === undefined
    ? text
    : { kind: "dialog", itemKind: itemKind ?? reference.kind, ref: dialog };
}

/** The kind of a related item in words. */
export const relatedKindLabel = (kind: string): string =>
  kind === "shaping-finding" ? "finding" : kind;
