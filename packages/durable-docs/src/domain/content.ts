import type { DocId } from "@livespec/contracts";
import type {
  ContentOf,
  DocItem,
  DocKind,
  ItemVersion,
  NoContent,
  StoredContent,
  WriteContent,
} from "./records.ts";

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

/** The living item a stored version describes (its change and timestamp are dropped). */
export function toDocItem(v: ItemVersion): DocItem {
  const { itemId, removed: _removed, changeId: _changeId, createdAt: _createdAt, ...rest } = v;
  return { ...rest, id: itemId };
}

const NO_CONTENT: { [K in DocKind]: { readonly kind: K; readonly content: null } } = {
  capability: { kind: "capability", content: null },
  requirement: { kind: "requirement", content: null },
  product: { kind: "product", content: null },
  constraints: { kind: "constraints", content: null },
  "glossary-term": { kind: "glossary-term", content: null },
  decision: { kind: "decision", content: null },
};

/** `kind` with no content, as on a remove op. */
export function withoutContent(kind: DocKind): NoContent {
  return NO_CONTENT[kind];
}
