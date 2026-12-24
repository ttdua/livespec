import type { DocumentType } from "@livespec/durable-docs/references";

/** The document type each spec document dialog kind shows, keyed by dialog kind. */
export const DIALOG_DOCUMENT_TYPES = {
  "spec-product": "product",
  "spec-constraints": "constraints",
  "spec-decision": "decision",
  "spec-term": "term",
} as const satisfies Readonly<Record<string, DocumentType>>;
