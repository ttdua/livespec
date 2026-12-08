import type { Generated } from "kysely";

/** Row of `reference_items`. `open` is 1/0, `updated_at` is epoch milliseconds. */
export interface ReferenceItemsTable {
  id: Generated<number>;
  project_id: string;
  kind: string;
  item_id: string;
  version: number;
  title: string;
  path: string;
  text: string;
  state: string;
  open: number;
  updated_at: number;
}

/** FTS5 trigram index; `rowid` equals `reference_items.id`. */
export interface ReferenceItemsFtsTable {
  rowid: number;
  title: string;
  path: string;
  text: string;
}

export interface ReferencesTables {
  reference_items: ReferenceItemsTable;
  reference_items_fts: ReferenceItemsFtsTable;
}
