import type { PackSkill } from "@livespec/skills";
import type { PackRecord, PackSourceSpec, PackVersion } from "../domain/pack.ts";
import type { PackManifest } from "../domain/manifest.ts";
import type { WorkflowPackTable, WorkflowPackVersionTable } from "./schema.ts";

type StoredSkill = {
  name: string;
  description: string;
  files: { path: string; base64: string }[];
};

export function packToRow(pack: PackRecord): WorkflowPackTable {
  return { id: pack.id, source: JSON.stringify(pack.source), name: pack.name };
}

export function rowToPack(row: WorkflowPackTable): PackRecord {
  return { id: row.id, name: row.name, source: JSON.parse(row.source) as PackSourceSpec };
}

export function versionToRow(v: PackVersion): WorkflowPackVersionTable {
  const skills: StoredSkill[] = v.skills.map((s) => ({
    name: s.name,
    description: s.description,
    files: s.files.map((f) => ({ path: f.path, base64: Buffer.from(f.bytes).toString("base64") })),
  }));
  return {
    id: v.id,
    pack_id: v.packId,
    number: v.number,
    source_revision: v.sourceRevision,
    content_hash: v.contentHash,
    manifest: JSON.stringify(v.manifest),
    skills: JSON.stringify(skills),
    installed_at: v.installedAt.getTime(),
  };
}

export function rowToVersion(row: WorkflowPackVersionTable): PackVersion {
  const skills: PackSkill[] = (JSON.parse(row.skills) as StoredSkill[]).map((s) => ({
    name: s.name,
    description: s.description,
    files: s.files.map((f) => ({
      path: f.path,
      bytes: new Uint8Array(Buffer.from(f.base64, "base64")),
    })),
  }));
  return {
    id: row.id,
    packId: row.pack_id,
    number: row.number,
    sourceRevision: row.source_revision,
    contentHash: row.content_hash,
    manifest: JSON.parse(row.manifest) as PackManifest,
    skills,
    installedAt: new Date(row.installed_at),
  };
}
