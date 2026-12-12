import { isRecord } from "@livespec/contracts";
import type { PackSkill } from "@livespec/skills";
import type { PackRecord, PackSourceSpec, PackVersion } from "../domain/pack.ts";
import type { PackManifest } from "../domain/manifest.ts";
import type { WorkflowPackTable, WorkflowPackVersionTable } from "./schema.ts";

type StoredSkill = {
  name: string;
  description: string;
  files: { path: string; base64: string }[];
};

const isStoredFile = (v: unknown): v is StoredSkill["files"][number] =>
  isRecord(v) && typeof v.path === "string" && typeof v.base64 === "string";

const isStoredSkill = (v: unknown): v is StoredSkill =>
  isRecord(v) &&
  typeof v.name === "string" &&
  typeof v.description === "string" &&
  Array.isArray(v.files) &&
  v.files.every(isStoredFile);

const isStoredSkills = (v: unknown): v is StoredSkill[] =>
  Array.isArray(v) && v.every(isStoredSkill);

const isSourceSpec = (v: unknown): v is PackSourceSpec =>
  isRecord(v) &&
  ((v.kind === "git" && typeof v.url === "string" && typeof v.ref === "string") ||
    (v.kind === "folder" && typeof v.path === "string") ||
    v.kind === "bundled");

/** Parses a stored JSON column; throws `corrupt <owner>` when it is not JSON or fails `guard`. */
function parseColumn<T>(text: string, owner: string, guard: (v: unknown) => v is T): T {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error(`corrupt ${owner}: invalid JSON`);
  }
  if (!guard(value)) throw new Error(`corrupt ${owner}: unexpected shape`);
  return value;
}

/** Shallow shape check; the manifest was fully validated when the version was installed. */
const isManifest = (v: unknown): v is PackManifest =>
  isRecord(v) &&
  typeof v.name === "string" &&
  Array.isArray(v.phases) &&
  isRecord(v.loops) &&
  isRecord(v.limits);

export function packToRow(pack: PackRecord): WorkflowPackTable {
  return { id: pack.id, source: JSON.stringify(pack.source), name: pack.name };
}

export function rowToPack(row: WorkflowPackTable): PackRecord {
  return {
    id: row.id,
    name: row.name,
    source: parseColumn(row.source, `workflow_pack ${row.id} source`, isSourceSpec),
  };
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
  const skills: PackSkill[] = parseColumn(
    row.skills,
    `workflow_pack_version ${row.id} skills`,
    isStoredSkills,
  ).map((s) => ({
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
    manifest: parseColumn(row.manifest, `workflow_pack_version ${row.id} manifest`, isManifest),
    skills,
    installedAt: new Date(row.installed_at),
  };
}
