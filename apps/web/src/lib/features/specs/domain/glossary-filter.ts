import type { TermRow } from "./types.ts";

/** Terms whose term or definition contains the text, ignoring case and surrounding whitespace. */
export function filterTerms(rows: readonly TermRow[], text: string): TermRow[] {
  const needle = text.trim().toLowerCase();
  if (needle === "") return [...rows];
  return rows.filter(
    (row) =>
      row.term.toLowerCase().includes(needle) || row.definition.toLowerCase().includes(needle),
  );
}
