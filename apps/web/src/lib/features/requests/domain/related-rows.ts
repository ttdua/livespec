import { formatReference } from "@livespec/references";
import type { RequestGroupItem, ShownEvidence } from "./types.ts";

/** A row of a related group: a chip or session to show, or the text of an earlier round. */
export type RelatedRow =
  Readonly<{ key: string; item: ShownEvidence }> | Readonly<{ key: string; text: string }>;

function rowOf(entry: RequestGroupItem): RelatedRow {
  if (entry.kind === "round") {
    return { key: `round:${entry.round}`, text: `Round ${entry.round} · ${entry.outcome}` };
  }
  if (entry.kind === "session") {
    return { key: `session:${entry.id}`, item: { sessionId: entry.id } };
  }
  return { key: formatReference(entry.reference), item: entry };
}

export const relatedRows = (items: readonly RequestGroupItem[]): readonly RelatedRow[] =>
  items.map(rowOf);
