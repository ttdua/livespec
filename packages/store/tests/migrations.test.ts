import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql, type Kysely } from "kysely";
import type { Migration } from "kysely/migration";
import { openStore } from "../src/connection";
import {
  MigrationNameError,
  migrateToLatest,
  validateMigrationNames,
  type ModuleMigrations,
} from "../src/migrations";

const noop: Migration = { up: async () => {} };

function moduleOf(module: string, names: readonly string[]): ModuleMigrations {
  return { module, migrations: Object.fromEntries(names.map((name) => [name, noop])) };
}

function nameError(modules: readonly ModuleMigrations[]): MigrationNameError {
  try {
    validateMigrationNames(modules);
  } catch (error) {
    if (error instanceof MigrationNameError) return error;
    throw error;
  }
  throw new Error("expected MigrationNameError");
}

describe("validateMigrationNames", () => {
  test("accepts well-formed names across modules", () => {
    expect(() =>
      validateMigrationNames([
        moduleOf("alpha", ["202601010000_alpha_create_items"]),
        moduleOf("beta", ["202601010100_beta_create_tags"]),
      ]),
    ).not.toThrow();
  });

  test("rejects a malformed name", () => {
    const error = nameError([moduleOf("alpha", ["2026_alpha_x"])]);
    expect(error.migrationName).toBe("2026_alpha_x");
    expect(error.reason).toBe("malformed");
    expect(error.message).toContain("2026_alpha_x");
    expect(nameError([moduleOf("alpha", ["202601010000_Alpha_x"])]).reason).toBe("malformed");
  });

  test("rejects a module mismatch", () => {
    const error = nameError([moduleOf("alpha", ["202601010000_beta_x"])]);
    expect(error.reason).toBe("module-mismatch");
    expect(error.migrationName).toBe("202601010000_beta_x");
  });

  test("rejects a duplicate name across sets", () => {
    const error = nameError([
      moduleOf("alpha", ["202601010000_alpha_x"]),
      moduleOf("alpha", ["202601010000_alpha_x"]),
    ]);
    expect(error.reason).toBe("duplicate");
  });
});

interface Schema {
  kysely_migration: { name: string };
  items: { id: number; label: string | null };
  tags: { id: number };
}

let dir: string;
let db: Kysely<Schema>;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "store-migrations-"));
  db = openStore<Schema>(join(dir, "store.sqlite"));
});

afterEach(async () => {
  await db.destroy();
  await rm(dir, { recursive: true, force: true });
});

function creating(log: string[], name: string, ddl: string): Migration {
  return {
    up: async (trx) => {
      log.push(name);
      await sql.raw(ddl).execute(trx);
    },
  };
}

async function recorded(): Promise<string[]> {
  const rows = await sql<{ name: string }>`select name from kysely_migration order by name`
    .execute(db)
    .catch(() => ({ rows: [] }));
  return rows.rows.map((row) => row.name);
}

async function tableExists(name: string): Promise<boolean> {
  const result = await sql<{ n: number }>`
    select count(*) as n from sqlite_master where type = 'table' and name = ${name}`.execute(db);
  return result.rows[0]?.n === 1;
}

describe("migrateToLatest", () => {
  const alphaName = "202601010100_alpha_create_items";
  const betaName = "202601010000_beta_create_tags";

  test("applies every migration of two modules in name order on a fresh database", async () => {
    const log: string[] = [];
    const applied = await migrateToLatest(db, [
      {
        module: "alpha",
        migrations: {
          [alphaName]: creating(
            log,
            alphaName,
            "create table items (id integer primary key, label text)",
          ),
        },
      },
      {
        module: "beta",
        migrations: {
          [betaName]: creating(log, betaName, "create table tags (id integer primary key)"),
        },
      },
    ]);
    expect(log).toEqual([betaName, alphaName]);
    expect(applied).toEqual([betaName, alphaName]);
    expect(await tableExists("items")).toBe(true);
    expect(await tableExists("tags")).toBe(true);
  });

  test("applies only the new migration on an existing database", async () => {
    const log: string[] = [];
    const addName = "202601010200_alpha_add_column";
    const first = creating(log, alphaName, "create table items (id integer primary key)");
    await migrateToLatest(db, [{ module: "alpha", migrations: { [alphaName]: first } }]);
    await sql`insert into items (id) values (1)`.execute(db);
    const applied = await migrateToLatest(db, [
      {
        module: "alpha",
        migrations: {
          [alphaName]: first,
          [addName]: creating(log, addName, "alter table items add column label text"),
        },
      },
    ]);
    expect(applied).toEqual([addName]);
    expect(log).toEqual([alphaName, addName]);
    const rows = await sql<{ id: number }>`select id from items`.execute(db);
    expect(rows.rows).toEqual([{ id: 1 }]);
  });

  test("applies nothing when up to date", async () => {
    const modules = [moduleOf("alpha", [alphaName])];
    await migrateToLatest(db, modules);
    expect(await migrateToLatest(db, modules)).toEqual([]);
  });

  test("rejects bad names before running anything", async () => {
    const log: string[] = [];
    const modules: ModuleMigrations[] = [
      {
        module: "alpha",
        migrations: {
          [alphaName]: creating(log, alphaName, "create table items (id integer primary key)"),
          "bad-name": noop,
        },
      },
    ];
    await expect(migrateToLatest(db, modules)).rejects.toBeInstanceOf(MigrationNameError);
    expect(await recorded()).toEqual([]);
    expect(await tableExists("items")).toBe(false);
    expect(log).toEqual([]);
  });

  test("stops on a failing migration and does not record it", async () => {
    const failName = "202601010200_alpha_fail";
    const log: string[] = [];
    const boom = new Error("boom");
    const modules: ModuleMigrations[] = [
      {
        module: "alpha",
        migrations: {
          [alphaName]: creating(log, alphaName, "create table items (id integer primary key)"),
          [failName]: {
            up: async () => {
              throw boom;
            },
          },
        },
      },
    ];
    await expect(migrateToLatest(db, modules)).rejects.toBe(boom);
    expect(await recorded()).not.toContain(failName);
  });
});
