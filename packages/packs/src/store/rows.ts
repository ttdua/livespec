import { PHASE_KINDS, SESSION_ROLES } from "@livespec/contracts";
import type { PackSkill } from "@livespec/skills";
import { parseStoredJson } from "@livespec/store";
import * as v from "valibot";
import { isCheckName, type CheckName } from "../domain/catalog.ts";
import { GATES, SUBAGENT_MODES } from "../domain/manifest.ts";
import type { PackRecord, PackVersion } from "../domain/pack.ts";
import type { PinnedFlow } from "../server/ports.ts";
import type { WorkflowPackTable, WorkflowPackVersionTable } from "./schema.ts";

const storedSkillsSchema = v.array(
  v.object({
    name: v.string(),
    description: v.string(),
    files: v.array(v.object({ path: v.string(), base64: v.string() })),
  }),
);

const sourceSpecSchema = v.variant("kind", [
  v.object({ kind: v.literal("git"), url: v.string(), ref: v.string() }),
  v.object({ kind: v.literal("folder"), path: v.string() }),
  v.object({ kind: v.literal("bundled") }),
]);

const counts = v.record(v.string(), v.number());
const phaseSkillsSchema = v.object({
  required: v.array(v.string()),
  optional: v.array(v.string()),
});
const subagentSchema = v.object({
  role: v.picklist(SESSION_ROLES),
  mode: v.picklist(SUBAGENT_MODES),
  when: v.exactOptional(v.array(v.string())),
  skills: v.exactOptional(v.array(v.string())),
  advisory: v.exactOptional(v.boolean()),
});
const phaseSchema = v.object({
  id: v.string(),
  kind: v.picklist(PHASE_KINDS),
  gate: v.picklist(GATES),
  checks: v.array(v.custom<CheckName>(isCheckName, "unknown check")),
  skills: v.record(v.picklist(SESSION_ROLES), phaseSkillsSchema),
  subagents: v.array(subagentSchema),
  fragments: v.record(v.string(), v.string()),
});
const flowManifestSchema = v.object({ phases: v.array(v.object({ id: v.string() })) });
const manifestSchema = v.object({
  name: v.string(),
  phases: v.array(phaseSchema),
  loops: counts,
  limits: counts,
});

/** The id, number and manifest phase ids of a version row; skills are not parsed. */
export function rowToFlow(
  row: Pick<WorkflowPackVersionTable, "id" | "number" | "manifest">,
): PinnedFlow {
  const manifest = parseStoredJson(
    flowManifestSchema,
    row.manifest,
    `workflow_pack_version ${row.id} manifest`,
  );
  return { id: row.id, number: row.number, phaseIds: manifest.phases.map((p) => p.id) };
}

export function packToRow(pack: PackRecord): WorkflowPackTable {
  return { id: pack.id, source: JSON.stringify(pack.source), name: pack.name };
}

export function rowToPack(row: WorkflowPackTable): PackRecord {
  return {
    id: row.id,
    name: row.name,
    source: parseStoredJson(sourceSpecSchema, row.source, `workflow_pack ${row.id} source`),
  };
}

export function versionToRow(version: PackVersion): WorkflowPackVersionTable {
  const skills: v.InferOutput<typeof storedSkillsSchema> = version.skills.map((s) => ({
    name: s.name,
    description: s.description,
    files: s.files.map((f) => ({ path: f.path, base64: Buffer.from(f.bytes).toString("base64") })),
  }));
  return {
    id: version.id,
    pack_id: version.packId,
    number: version.number,
    source_revision: version.sourceRevision,
    content_hash: version.contentHash,
    manifest: JSON.stringify(version.manifest),
    skills: JSON.stringify(skills),
    installed_at: version.installedAt.getTime(),
  };
}

export function rowToVersion(row: WorkflowPackVersionTable): PackVersion {
  const skills: PackSkill[] = parseStoredJson(
    storedSkillsSchema,
    row.skills,
    `workflow_pack_version ${row.id} skills`,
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
    manifest: parseStoredJson(
      manifestSchema,
      row.manifest,
      `workflow_pack_version ${row.id} manifest`,
    ),
    skills,
    installedAt: new Date(row.installed_at),
  };
}
