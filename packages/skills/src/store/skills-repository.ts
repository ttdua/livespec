import type { Kysely, Selectable } from "kysely";
import * as v from "valibot";
import {
  isOneOf,
  PHASE_KINDS,
  SESSION_ROLES,
  type ProjectId,
  type SessionId,
} from "@livespec/contracts";
import { SKILL_DELIVERIES } from "@livespec/model-pools";
import { parseStoredJson, storedId } from "@livespec/store";
import type {
  DeliveryItem,
  DeliveryRecord,
  DeliveryWarning,
  ProjectSkillSetting,
  SkillRecord,
  SkillVersion,
  SnapshotFile,
  SourceRecord,
  SourceSpec,
} from "../domain/values.ts";
import type { SkillsDb, SkillsTables } from "./schema.ts";

export type SkillsRepository = ReturnType<typeof skillsRepository>;

const SourceSpecSchema = v.variant("kind", [
  v.object({ kind: v.literal("git"), url: v.string(), ref: v.string() }),
  v.object({ kind: v.literal("folder"), path: v.string() }),
]);

function parseSpec(text: string, owner: string): SourceSpec {
  return parseStoredJson(SourceSpecSchema, text, owner);
}

function parseStrings<const V extends readonly string[]>(
  values: V,
  text: string | null,
  owner: string,
): readonly V[number][] | null {
  if (text === null) return null;
  return parseStoredJson(v.array(v.picklist(values)), text, owner);
}

/** Reads one enum column; a stored value outside `values` is corruption, named by `owner`. */
function stored<const V extends readonly string[]>(
  values: V,
  value: string,
  what: string,
  owner: string,
): V[number] {
  if (!isOneOf(values, value)) throw new Error(`corrupt ${owner}: unknown ${what} ${value}`);
  return value;
}

const SKILL_KINDS = ["shared", "workflow"] as const;
const ITEM_OUTCOMES = ["delivered", "not-delivered"] as const;
const ITEM_REASONS = ["shadowed-by-pack", "path-exists", "link-failed"] as const;
const WARNING_CODES = ["skill-collision", "path-exists", "link-failed"] as const;

const toDate = (iso: string, owner: string): Date => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) throw new Error(`corrupt ${owner}: invalid date`);
  return d;
};

type SourceRow = Selectable<SkillsTables["skill_sources"]>;
const toSource = (r: SourceRow): SourceRecord => ({
  id: r.id,
  spec: parseSpec(r.spec, `source ${r.id}`),
  revision: r.revision,
  fetchedAt: toDate(r.fetched_at, `source ${r.id}`),
});

const toVersion = (r: Selectable<SkillsTables["skill_versions"]>): SkillVersion => ({
  name: r.name,
  version: r.version,
  contentHash: r.content_hash,
  revision: r.revision,
  fetchedAt: toDate(r.fetched_at, `skill version ${r.name}@${r.version}`),
});

const toSkill = (r: SkillsTables["skills"]): SkillRecord => ({
  name: r.name,
  description: r.description,
  kind: "shared",
  sourceId: r.source_id,
  latestVersion: r.latest_version,
  orphaned: r.orphaned === 1,
});

export function skillsRepository(db: Kysely<SkillsDb>) {
  return {
    async insertSource(spec: SourceSpec, revision: string, at: Date): Promise<number> {
      const row = await db
        .insertInto("skill_sources")
        .values({ spec: JSON.stringify(spec), revision, fetched_at: at.toISOString() })
        .returning("id")
        .executeTakeFirstOrThrow();
      return row.id;
    },

    async findSource(id: number): Promise<SourceRecord | undefined> {
      const row = await db
        .selectFrom("skill_sources")
        .selectAll()
        .where("id", "=", id)
        .executeTakeFirst();
      return row === undefined ? undefined : toSource(row);
    },

    async listSources(): Promise<readonly SourceRecord[]> {
      const rows = await db.selectFrom("skill_sources").selectAll().orderBy("id").execute();
      return rows.map(toSource);
    },

    async setSourceRevision(id: number, revision: string, at: Date): Promise<void> {
      await db
        .updateTable("skill_sources")
        .set({ revision, fetched_at: at.toISOString() })
        .where("id", "=", id)
        .execute();
    },

    async findSkill(name: string): Promise<SkillRecord | undefined> {
      const row = await db
        .selectFrom("skills")
        .selectAll()
        .where("name", "=", name)
        .executeTakeFirst();
      return row === undefined ? undefined : toSkill(row);
    },

    async listSkills(): Promise<readonly SkillRecord[]> {
      const rows = await db.selectFrom("skills").selectAll().orderBy("name").execute();
      return rows.map(toSkill);
    },

    async listSkillsOfSource(id: number): Promise<readonly SkillRecord[]> {
      const rows = await db
        .selectFrom("skills")
        .selectAll()
        .where("source_id", "=", id)
        .orderBy("name")
        .execute();
      return rows.map(toSkill);
    },

    async insertSkill(rec: SkillRecord): Promise<void> {
      await db
        .insertInto("skills")
        .values({
          name: rec.name,
          description: rec.description,
          source_id: rec.sourceId,
          latest_version: rec.latestVersion,
          orphaned: rec.orphaned ? 1 : 0,
        })
        .execute();
    },

    /** Appends the next version of a skill and returns its number. */
    async addVersion(
      name: string,
      source: { contentHash: string; revision: string; at: Date },
    ): Promise<number> {
      const last = await db
        .selectFrom("skill_versions")
        .select((eb) => eb.fn.max("version").as("v"))
        .where("name", "=", name)
        .executeTakeFirst();
      const version = (last?.v ?? 0) + 1;
      await db
        .insertInto("skill_versions")
        .values({
          name,
          version,
          content_hash: source.contentHash,
          revision: source.revision,
          fetched_at: source.at.toISOString(),
        })
        .execute();
      await db
        .updateTable("skills")
        .set({ latest_version: version })
        .where("name", "=", name)
        .execute();
      return version;
    },

    async setDescription(name: string, description: string): Promise<void> {
      await db.updateTable("skills").set({ description }).where("name", "=", name).execute();
    },

    async setOrphaned(name: string, flag: boolean): Promise<void> {
      await db
        .updateTable("skills")
        .set({ orphaned: flag ? 1 : 0 })
        .where("name", "=", name)
        .execute();
    },

    async listVersions(name: string): Promise<readonly SkillVersion[]> {
      const rows = await db
        .selectFrom("skill_versions")
        .selectAll()
        .where("name", "=", name)
        .orderBy("version")
        .execute();
      return rows.map(toVersion);
    },

    /** Every skill's versions in one query, keyed by name and ordered by version. */
    async allVersions(): Promise<ReadonlyMap<string, readonly SkillVersion[]>> {
      const rows = await db
        .selectFrom("skill_versions")
        .selectAll()
        .orderBy("name")
        .orderBy("version")
        .execute();
      const byName = new Map<string, SkillVersion[]>();
      for (const r of rows) {
        const list = byName.get(r.name) ?? [];
        list.push(toVersion(r));
        byName.set(r.name, list);
      }
      return byName;
    },

    async latestVersions(): Promise<
      readonly { name: string; version: number; contentHash: string }[]
    > {
      const rows = await db
        .selectFrom("skills")
        .innerJoin("skill_versions", (j) =>
          j
            .onRef("skill_versions.name", "=", "skills.name")
            .onRef("skill_versions.version", "=", "skills.latest_version"),
        )
        .select([
          "skills.name as name",
          "skill_versions.version as version",
          "skill_versions.content_hash as contentHash",
        ])
        .orderBy("skills.name")
        .execute();
      return rows;
    },

    /** Idempotent: files already stored under the hash are kept. */
    async putFiles(contentHash: string, files: readonly SnapshotFile[]): Promise<void> {
      if (files.length === 0) return;
      await db
        .insertInto("skill_files")
        .values(files.map((f) => ({ content_hash: contentHash, path: f.path, bytes: f.bytes })))
        .onConflict((oc) => oc.columns(["content_hash", "path"]).doNothing())
        .execute();
    },

    async readFiles(contentHash: string): Promise<readonly SnapshotFile[]> {
      const rows = await db
        .selectFrom("skill_files")
        .selectAll()
        .where("content_hash", "=", contentHash)
        .orderBy("path")
        .execute();
      return rows.map((r) => ({ path: r.path, bytes: new Uint8Array(r.bytes) }));
    },

    async settings(projectId: ProjectId): Promise<readonly ProjectSkillSetting[]> {
      const rows = await db
        .selectFrom("project_skill_settings")
        .selectAll()
        .where("project_id", "=", projectId)
        .orderBy("name")
        .execute();
      return rows.map((r) => {
        const owner = `setting ${r.project_id}/${r.name}`;
        return {
          name: r.name,
          enabled: r.enabled === 1,
          roles: parseStrings(SESSION_ROLES, r.roles, `${owner} roles`),
          phaseKinds: parseStrings(PHASE_KINDS, r.phase_kinds, `${owner} phase kinds`),
        };
      });
    },

    async putSetting(projectId: ProjectId, s: ProjectSkillSetting): Promise<void> {
      const values = {
        project_id: projectId,
        name: s.name,
        enabled: s.enabled ? 1 : 0,
        roles: s.roles === null ? null : JSON.stringify(s.roles),
        phase_kinds: s.phaseKinds === null ? null : JSON.stringify(s.phaseKinds),
      };
      await db
        .insertInto("project_skill_settings")
        .values(values)
        .onConflict((oc) =>
          oc.columns(["project_id", "name"]).doUpdateSet({
            enabled: values.enabled,
            roles: values.roles,
            phase_kinds: values.phase_kinds,
          }),
        )
        .execute();
    },

    async deleteSetting(projectId: ProjectId, name: string): Promise<void> {
      await db
        .deleteFrom("project_skill_settings")
        .where("project_id", "=", projectId)
        .where("name", "=", name)
        .execute();
    },

    async findDelivery(sessionId: SessionId): Promise<DeliveryRecord | undefined> {
      const head = await db
        .selectFrom("skill_deliveries")
        .selectAll()
        .where("session_id", "=", sessionId)
        .executeTakeFirst();
      if (head === undefined) return undefined;
      const items = await db
        .selectFrom("skill_delivery_items")
        .selectAll()
        .where("session_id", "=", sessionId)
        .orderBy("position")
        .execute();
      const warnings = await db
        .selectFrom("skill_delivery_warnings")
        .selectAll()
        .where("session_id", "=", sessionId)
        .orderBy("seq")
        .execute();
      const owner = `delivery ${sessionId}`;
      return {
        sessionId,
        projectId: storedId("project", owner, head.project_id),
        agentId: storedId("agent", owner, head.agent_id),
        role: stored(SESSION_ROLES, head.role, "role", owner),
        phaseKind:
          head.phase_kind === null ? null : stored(PHASE_KINDS, head.phase_kind, "phase", owner),
        packVersionId: head.pack_version_id,
        method: stored(SKILL_DELIVERIES, head.method, "method", owner),
        worktreeDir: head.worktree_dir,
        createdAt: toDate(head.created_at, owner),
        items: items.map((i): DeliveryItem => ({
          position: i.position,
          name: i.name,
          kind: stored(SKILL_KINDS, i.kind, "kind", `${owner} item ${i.name}`),
          version: i.version,
          contentHash: i.content_hash,
          path: i.path,
          outcome: stored(ITEM_OUTCOMES, i.outcome, "outcome", `${owner} item ${i.name}`),
          reason:
            i.reason === null
              ? null
              : stored(ITEM_REASONS, i.reason, "reason", `${owner} item ${i.name}`),
        })),
        warnings: warnings.map((w): DeliveryWarning => ({
          code: stored(WARNING_CODES, w.code, "warning code", `${owner} warning ${w.skill}`),
          skill: w.skill,
          ...(w.path === null ? {} : { path: w.path }),
        })),
      };
    },

    async insertDelivery(r: DeliveryRecord): Promise<void> {
      await db
        .insertInto("skill_deliveries")
        .values({
          session_id: r.sessionId,
          project_id: r.projectId,
          agent_id: r.agentId,
          role: r.role,
          phase_kind: r.phaseKind,
          pack_version_id: r.packVersionId,
          method: r.method,
          worktree_dir: r.worktreeDir,
          created_at: r.createdAt.toISOString(),
        })
        .execute();
      if (r.items.length > 0) {
        await db
          .insertInto("skill_delivery_items")
          .values(
            r.items.map((i) => ({
              session_id: r.sessionId,
              position: i.position,
              name: i.name,
              kind: i.kind,
              version: i.version,
              content_hash: i.contentHash,
              path: i.path,
              outcome: i.outcome,
              reason: i.reason,
            })),
          )
          .execute();
      }
      if (r.warnings.length > 0) {
        await db
          .insertInto("skill_delivery_warnings")
          .values(
            r.warnings.map((w, seq) => ({
              session_id: r.sessionId,
              seq,
              code: w.code,
              skill: w.skill,
              path: w.path ?? null,
            })),
          )
          .execute();
      }
    },
  };
}
