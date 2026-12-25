/** Row of `shipment`. `pull` and `problem` are JSON text. */
export interface ShipmentTable {
  change_id: string;
  project_id: string;
  request_id: string;
  approved_head: string | null;
  version: number;
  stage: string;
  pull: string | null;
  merge_sha: string | null;
  problem: string | null;
  /** 1 while a `merging` shipment holds an approval newer than its merge, else null. */
  approval_waiting: number | null;
}

export interface ShippingTables {
  shipment: ShipmentTable;
}
