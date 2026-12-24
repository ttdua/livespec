/** Row of `forge_items`. `read_at` is epoch milliseconds. */
export interface ForgeItemTable {
  project_id: string;
  number: number;
  kind: string;
  title: string;
  body: string;
  state: string;
  version: number;
  read_at: number;
}

/** Row of `forge_item_misses`: a number the forge does not have. */
export interface ForgeItemMissTable {
  project_id: string;
  number: number;
  checked_at: number;
}

export interface ForgeItemsTables {
  forge_items: ForgeItemTable;
  forge_item_misses: ForgeItemMissTable;
}
