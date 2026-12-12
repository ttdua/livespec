import type { DocId } from "@livespec/contracts";
import type { ContentOf, DocItem, DocKind, StoredContent, WriteContent } from "./records.ts";

/** Any shape a document's content takes: living, stored on an op, or written by a caller. */
type AnyContent = ContentOf<DocKind> | StoredContent<DocKind> | WriteContent<DocKind>;

/** Capability a requirement belongs to; `undefined` for any other content. */
export function capabilityIdOf(content: AnyContent | null | undefined): DocId | undefined {
  return content !== null && content !== undefined && "capabilityId" in content
    ? content.capabilityId
    : undefined;
}

/** Position of a stored requirement; `undefined` for any other content. */
export function positionOf(content: AnyContent | null | undefined): number | undefined {
  return content !== null && content !== undefined && "position" in content
    ? content.position
    : undefined;
}

/** Name of a capability; `undefined` for any other content. */
export function capabilityNameOf(content: AnyContent | null | undefined): string | undefined {
  return content !== null && content !== undefined && "purpose" in content
    ? content.name
    : undefined;
}

/** Number of a decision; `undefined` for any other content or a decision not yet numbered. */
export function decisionNumberOf(content: AnyContent | null | undefined): number | undefined {
  return content !== null &&
    content !== undefined &&
    "status" in content &&
    "number" in content &&
    typeof content.number === "number"
    ? content.number
    : undefined;
}

/**
 * Pairs an id and kind with content. TypeScript cannot correlate `kind` with the
 * content union across an object literal, so the callers' kind/content pairing is trusted here.
 */
export function docItem(id: DocId, kind: DocKind, version: number, content: AnyContent): DocItem {
  // oxlint-disable-next-line typescript/consistent-type-assertions, typescript/no-unsafe-type-assertion -- kind/content correlation is not expressible for a union of unions
  return { id, kind, version, content } as DocItem;
}
