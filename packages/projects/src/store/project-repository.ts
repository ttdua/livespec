import { domainError, err, ok, type ProjectId } from "@livespec/contracts";
import type { OutboxTables } from "@livespec/store";
import type { Kysely } from "kysely";
import type { ProjectRepository } from "../server/ports.ts";
import { projectHistoryToRow, projectToRow, rowToProject, rowToProjectHistory } from "./rows.ts";
import type { ProjectsTables } from "./schema.ts";

const UNIQUE_REPO_COLUMNS = ["projects.host", "projects.owner", "projects.name"];

function isRepoUniqueViolation(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  if (!("code" in error) || error.code !== "SQLITE_CONSTRAINT_UNIQUE") return false;
  return UNIQUE_REPO_COLUMNS.every((column) => error.message.includes(column));
}

export function sqliteProjectRepository(
  db: Kysely<OutboxTables & ProjectsTables>,
): ProjectRepository {
  return {
    async findById(id) {
      const row = await db
        .selectFrom("projects")
        .selectAll()
        .where("id", "=", id)
        .executeTakeFirst();
      return row === undefined ? undefined : rowToProject(row);
    },

    async insert(project, history) {
      try {
        await db.insertInto("projects").values(projectToRow(project)).execute();
      } catch (error) {
        // A duplicate id is a defect even when the repository also collides.
        if (isRepoUniqueViolation(error) && !(await idTaken(db, project.id))) {
          const { host, owner, name } = project.repo;
          return err(
            domainError("project-exists", `project ${host}/${owner}/${name} already exists`),
          );
        }
        throw error;
      }
      await db
        .insertInto("project_settings_versions")
        .values(projectHistoryToRow(project.id, history))
        .execute();
      return ok(undefined);
    },

    async saveSettings(id, expectedVersion, next, history) {
      const updated = await db
        .updateTable("projects")
        .set({ settings_version: next.version, settings: JSON.stringify(next.value) })
        .where("id", "=", id)
        .where("settings_version", "=", expectedVersion)
        .executeTakeFirst();
      if (updated.numUpdatedRows === 0n) {
        return err(
          domainError("settings-conflict", `settings of project ${id} changed concurrently`),
        );
      }
      await db
        .insertInto("project_settings_versions")
        .values(projectHistoryToRow(id, history))
        .execute();
      return ok(undefined);
    },

    async remove(id) {
      await db.deleteFrom("project_settings_versions").where("project_id", "=", id).execute();
      const deleted = await db.deleteFrom("projects").where("id", "=", id).executeTakeFirst();
      return deleted.numDeletedRows > 0n;
    },

    async history(id: ProjectId) {
      const rows = await db
        .selectFrom("project_settings_versions")
        .selectAll()
        .where("project_id", "=", id)
        .orderBy("version", "desc")
        .execute();
      return rows.map(rowToProjectHistory);
    },

    async list() {
      const rows = await db
        .selectFrom("projects")
        .selectAll()
        .orderBy("created_at", "asc")
        .orderBy("id", "asc")
        .execute();
      return rows.map(rowToProject);
    },
  };
}

async function idTaken(db: Kysely<OutboxTables & ProjectsTables>, id: string): Promise<boolean> {
  const row = await db.selectFrom("projects").select("id").where("id", "=", id).executeTakeFirst();
  return row !== undefined;
}
