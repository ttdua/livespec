import type { DocId } from "@livespec/contracts";
import type {
  DocItem,
  DocKind,
  ItemVersion,
  NoContent,
  StoredTagged,
  VersionContent,
  WrittenContent,
} from "./records.ts";

/** Any item, version or op of a kind, in any content shape; `kind` discriminates `content`. */
type Tagged = VersionContent | StoredTagged | WrittenContent | NoContent;

type Maybe = Tagged | null | undefined;

/** Capability a requirement belongs to; `undefined` for any other kind or no content. */
export function capabilityIdOf(of: Maybe): DocId | undefined {
  return of?.kind === "requirement" && of.content !== null ? of.content.capabilityId : undefined;
}

/** Position of a stored requirement; `undefined` for any other kind, no content or a written one. */
export function positionOf(of: Maybe): number | undefined {
  return of?.kind === "requirement" && of.content !== null && "position" in of.content
    ? of.content.position
    : undefined;
}

/** Name of a capability; `undefined` for any other kind or no content. */
export function capabilityNameOf(of: Maybe): string | undefined {
  return of?.kind === "capability" && of.content !== null ? of.content.name : undefined;
}

/** Number of a decision; `undefined` for any other kind, no content or a decision not yet numbered. */
export function decisionNumberOf(of: Maybe): number | undefined {
  return of?.kind === "decision" && of.content !== null && "number" in of.content
    ? of.content.number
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
