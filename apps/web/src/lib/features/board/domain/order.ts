import type { BoardRow } from "./types.ts";

/** Waiting rows first, then most recent update, then name. */
export function orderRows(rows: readonly BoardRow[]): BoardRow[] {
  return rows.toSorted(
    (a, b) =>
      Number(b.waiting) - Number(a.waiting) ||
      Date.parse(b.updatedAt) - Date.parse(a.updatedAt) ||
      a.name.localeCompare(b.name),
  );
}
