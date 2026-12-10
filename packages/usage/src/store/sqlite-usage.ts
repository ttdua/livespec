import {
  domainError,
  err,
  ok,
  type Async,
  type UsagePort,
  type UsageQuery,
  type UsageRecord,
} from "@livespec/contracts";
import type { Kysely } from "kysely";
import { recordToRow, rowToRecord } from "./rows.ts";
import type { UsageTables } from "./schema.ts";

function requireCount(name: string, value: number): void {
  if (!Number.isInteger(value) || value < 0) {
    throw new RangeError(`${name} must be a non-negative integer, got ${value}`);
  }
}

function validate(r: UsageRecord): void {
  requireCount("tokens.input", r.tokens.input);
  requireCount("tokens.output", r.tokens.output);
  requireCount("tokens.cacheRead", r.tokens.cacheRead);
  requireCount("tokens.cacheWrite", r.tokens.cacheWrite);
  requireCount("durationMs", r.durationMs);
}

/** Same fields, compared by value; key order and date identity do not matter. */
function sameRecord(a: UsageRecord, b: UsageRecord): boolean {
  return JSON.stringify(recordToRow(a)) === JSON.stringify(recordToRow(b));
}

/** `UsagePort` over the `usage_records` table; works on a handle or a transaction. */
export class SqliteUsage implements UsagePort {
  constructor(private readonly db: Kysely<UsageTables>) {}

  async record(r: UsageRecord): Async<void, "conflict"> {
    validate(r);
    const row = recordToRow(r);
    const inserted = await this.db
      .insertInto("usage_records")
      .values(row)
      .onConflict((oc) => oc.column("id").doNothing())
      .executeTakeFirst();
    if (inserted.numInsertedOrUpdatedRows !== 0n) return ok(undefined);
    const existing = await this.db
      .selectFrom("usage_records")
      .selectAll()
      .where("id", "=", r.id)
      .executeTakeFirstOrThrow();
    if (sameRecord(rowToRecord(existing), r)) return ok(undefined);
    return err(domainError("conflict", "usage record id reused with different content"));
  }

  async list(q: UsageQuery): Promise<readonly UsageRecord[]> {
    if (q.changeIds?.length === 0) return [];
    let query = this.db.selectFrom("usage_records").selectAll();
    if (q.projectId !== undefined) query = query.where("project_id", "=", q.projectId);
    if (q.changeId !== undefined) query = query.where("change_id", "=", q.changeId);
    if (q.changeIds !== undefined) query = query.where("change_id", "in", [...q.changeIds]);
    if (q.sessionId !== undefined) query = query.where("session_id", "=", q.sessionId);
    if (q.from !== undefined) query = query.where("at", ">=", q.from.getTime());
    if (q.to !== undefined) query = query.where("at", "<", q.to.getTime());
    const rows = await query.orderBy("at").orderBy("id").execute();
    return rows.map(rowToRecord);
  }

  async deleteBefore(cutoff: Date): Promise<number> {
    const result = await this.db
      .deleteFrom("usage_records")
      .where("at", "<", cutoff.getTime())
      .executeTakeFirst();
    return Number(result.numDeletedRows);
  }
}
