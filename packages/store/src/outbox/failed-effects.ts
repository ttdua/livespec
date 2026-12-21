import type { Kysely } from "kysely";
import type { OutboxTables } from "./schema";

/** A `failed` effect as shown to an operator; the payload is never exposed. */
export interface FailedEffectRow {
  readonly id: number;
  readonly kind: string;
  readonly idempotencyKey: string;
  readonly lastError: string;
  readonly failedAt: Date;
}

/** Lists `failed` effects, newest first. */
export async function listFailedEffects(
  db: Kysely<OutboxTables>,
): Promise<readonly FailedEffectRow[]> {
  const rows = await db
    .selectFrom("store_effects")
    .select(["id", "kind", "idempotency_key", "last_error", "updated_at"])
    .where("state", "=", "failed")
    .orderBy("updated_at", "desc")
    .orderBy("id", "desc")
    .execute();
  return rows.map((row) => ({
    id: row.id,
    kind: row.kind,
    idempotencyKey: row.idempotency_key,
    lastError: row.last_error ?? "",
    failedAt: new Date(row.updated_at),
  }));
}
