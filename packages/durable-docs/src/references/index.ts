export const DOCUMENT_TYPES = ["product", "constraints", "decision", "term"] as const;

export type DocumentType = (typeof DOCUMENT_TYPES)[number];

/** Reference id of a document item: `<type>:<itemId>`. */
export function documentReferenceId(type: DocumentType, itemId: string): string {
  return `${type}:${itemId}`;
}

/**
 * Type and item id of a document reference id, cut at its first `:`; `undefined`
 * for an unknown type or an empty item id.
 */
export function parseDocumentReferenceId(
  id: string,
): { readonly type: DocumentType; readonly itemId: string } | undefined {
  const cut = id.indexOf(":");
  const type = DOCUMENT_TYPES.find((known) => known === id.slice(0, cut));
  const itemId = id.slice(cut + 1);
  return cut === -1 || type === undefined || itemId === "" ? undefined : { type, itemId };
}

/**
 * Requirement item id of a scenario reference id: the part before its last `:`;
 * `undefined` when the id has no `:` or that part is empty.
 */
export function requirementOfScenario(id: string): string | undefined {
  const cut = id.lastIndexOf(":");
  return cut > 0 ? id.slice(0, cut) : undefined;
}
