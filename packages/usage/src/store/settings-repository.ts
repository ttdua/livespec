import type { Kysely } from "kysely";
import { DEFAULT_USAGE_SETTINGS, type UsageSettings, type Versioned } from "../domain/settings.ts";
import type { UsageTables } from "./schema.ts";

/** Stores the single usage settings row with optimistic versioning. */
export class SettingsRepository {
  constructor(private readonly db: Kysely<UsageTables>) {}

  async get(at: Date): Promise<Versioned<UsageSettings>> {
    await this.db
      .insertInto("usage_settings")
      .values({
        id: 1,
        retention_days: DEFAULT_USAGE_SETTINGS.retentionDays,
        version: 1,
        updated_at: at.getTime(),
      })
      .onConflict((oc) => oc.column("id").doNothing())
      .execute();
    const row = await this.db
      .selectFrom("usage_settings")
      .selectAll()
      .where("id", "=", 1)
      .executeTakeFirstOrThrow();
    return { version: row.version, value: { retentionDays: row.retention_days } };
  }

  async update(
    expectedVersion: number,
    s: UsageSettings,
    at: Date,
  ): Promise<Versioned<UsageSettings> | undefined> {
    const result = await this.db
      .updateTable("usage_settings")
      .set({
        retention_days: s.retentionDays,
        version: expectedVersion + 1,
        updated_at: at.getTime(),
      })
      .where("id", "=", 1)
      .where("version", "=", expectedVersion)
      .executeTakeFirst();
    if (result.numUpdatedRows === 0n) return undefined;
    return { version: expectedVersion + 1, value: { retentionDays: s.retentionDays } };
  }
}
