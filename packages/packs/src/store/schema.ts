/** Row of `workflow_pack`; `source` is JSON text of a `PackSourceSpec`. */
export interface WorkflowPackTable {
  id: string;
  source: string;
  name: string;
}

/** Row of `workflow_pack_version`; `manifest` and `skills` are JSON text, times epoch ms. */
export interface WorkflowPackVersionTable {
  id: string;
  pack_id: string;
  number: number;
  source_revision: string;
  content_hash: string;
  manifest: string;
  /** JSON array of `{ name, description, files: { path, base64 }[] }`. */
  skills: string;
  installed_at: number;
}

export interface PacksTables {
  workflow_pack: WorkflowPackTable;
  workflow_pack_version: WorkflowPackVersionTable;
}
