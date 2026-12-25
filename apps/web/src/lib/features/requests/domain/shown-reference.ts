import type { Reference } from "@livespec/references";
import type { ShownEvidence, ShownReference } from "./types.ts";

/** A chip the request cites; only a `change` never says `changed`, as its version moves with every step. */
export const citedReference = (reference: Reference): ShownReference => ({
  reference,
  label: reference.kind.replaceAll("-", " "),
  trackVersion: reference.kind !== "change",
});

/** A chip of an item the request names without a version, so it never says `changed`. */
export const namedReference = (
  kind: Reference["kind"],
  id: string,
  label: string = kind.replaceAll("-", " "),
): ShownReference => ({ reference: { kind, id, version: 1 }, label, trackVersion: false });

export const shownEvidence = (references: readonly Reference[]): readonly ShownEvidence[] =>
  references.map((r) => (r.kind === "session" ? { sessionId: r.id } : citedReference(r)));
