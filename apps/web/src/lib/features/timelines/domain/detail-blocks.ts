import type { DetailBlock, LabelledReference, RowDetail } from "./types.ts";

export const NO_DETAIL: RowDetail = { brief: [], report: [], documents: [] };

/** The document of an earlier iteration, which is not stored. */
export const REPLACED: readonly DetailBlock[] = [{ kind: "replaced" }];

export const textBlock = (text: string): DetailBlock => ({ kind: "text", text });

/** A list block, or nothing for an empty list. */
export const listBlock = (items: readonly string[]): readonly DetailBlock[] =>
  items.length === 0 ? [] : [{ kind: "list", items }];

/** A references block, or nothing for an empty list. */
export const referencesBlock = (items: readonly LabelledReference[]): readonly DetailBlock[] =>
  items.length === 0 ? [] : [{ kind: "references", items }];
