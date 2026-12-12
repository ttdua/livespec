import type { Kysely } from "kysely";
import { Migrator, type Migration, type MigrationProvider } from "kysely/migration";

/** A module's migrations, keyed by name `<12-digit timestamp>_<module>_<snake_case>`. */
export interface ModuleMigrations {
  readonly module: string;
  readonly migrations: Readonly<Record<string, Migration>>;
}

/** Thrown when a migration name is malformed, belongs to another module, or is duplicated. */
export class MigrationNameError extends Error {
  readonly migrationName: string;
  readonly reason: "malformed" | "module-mismatch" | "duplicate";

  constructor(migrationName: string, reason: "malformed" | "module-mismatch" | "duplicate") {
    super(`Migration "${migrationName}" is ${reason}`);
    this.name = "MigrationNameError";
    this.migrationName = migrationName;
    this.reason = reason;
  }
}

const MIGRATION_NAME = /^(\d{12})_([a-z][a-z0-9]*)_([a-z0-9_]+)$/;

/** Throws `MigrationNameError` for the first invalid or duplicate migration name. */
export function validateMigrationNames(modules: readonly ModuleMigrations[]): void {
  const seen = new Set<string>();
  for (const { module, migrations } of modules) {
    for (const name of Object.keys(migrations)) {
      const match = MIGRATION_NAME.exec(name);
      if (match === null) throw new MigrationNameError(name, "malformed");
      if (match[2] !== module) throw new MigrationNameError(name, "module-mismatch");
      if (seen.has(name)) throw new MigrationNameError(name, "duplicate");
      seen.add(name);
    }
  }
}

/**
 * Validates names, then applies every pending migration in one global name order.
 * Returns the names applied in this run; rethrows the migrator's error.
 */
export async function migrateToLatest<DB>(
  db: Kysely<DB>,
  modules: readonly ModuleMigrations[],
): Promise<readonly string[]> {
  validateMigrationNames(modules);
  const provider: MigrationProvider = {
    getMigrations: async () =>
      Object.fromEntries(modules.flatMap((m) => Object.entries(m.migrations))),
  };
  const migrator = new Migrator({ db, provider });
  const { error, results } = await migrator.migrateToLatest();
  if (error !== undefined) {
    throw error instanceof Error ? error : new Error("Migration failed", { cause: error });
  }
  return (results ?? []).filter((r) => r.status === "Success").map((r) => r.migrationName);
}
