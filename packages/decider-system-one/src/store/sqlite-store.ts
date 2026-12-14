import { domainError, err, isRecord, ok } from "@livespec/contracts";
import { sql, type Kysely } from "kysely";
import { EFFORT_SEED, validateParameters } from "../domain/effort-params.ts";
import { TIER_SEED, validateTierParameters } from "../domain/tier-params.ts";
import type { DeciderStrategy } from "../domain/entry.ts";
import type { DeciderStore } from "../server/ports.ts";
import { decisionToRow, entryToRow, parametersToRow, tierParametersToRow } from "./rows.ts";
import {
  parseStoredDecision,
  parseStoredEntry,
  parseStoredParameters,
  parseStoredTierParameters,
} from "./parse-stored.ts";
import type { DecidersTables } from "./schema.ts";

const DUPLICATE_CODES = ["SQLITE_CONSTRAINT_PRIMARYKEY", "SQLITE_CONSTRAINT_UNIQUE"];
const STRATEGIES: readonly DeciderStrategy[] = ["ordered", "round-robin", "random"];

/** True when the error is a primary-key or unique violation, the duplicate-row case. */
function isDuplicateKey(error: unknown): boolean {
  return (
    error instanceof Error && isRecord(error) && DUPLICATE_CODES.includes(String(error["code"]))
  );
}

export function sqliteDeciderStore(db: Kysely<DecidersTables>): DeciderStore {
  return {
    async listEntries() {
      const rows = await db
        .selectFrom("decider_entries")
        .selectAll()
        .orderBy("position")
        // Kysely does not type SQLite's implicit rowid, hence the raw reference.
        .orderBy(sql`rowid`)
        .execute();
      return rows.map(parseStoredEntry);
    },

    async insertEntry(e) {
      try {
        await db.insertInto("decider_entries").values(entryToRow(e)).execute();
      } catch (error) {
        if (isDuplicateKey(error)) {
          return err(domainError("entry-exists", `decider ${e.id} already exists`));
        }
        throw error;
      }
      return ok(undefined);
    },

    async saveEntry(e) {
      const { id, ...fields } = entryToRow(e);
      await db
        .insertInto("decider_entries")
        .values({ id, ...fields })
        .onConflict((oc) => oc.column("id").doUpdateSet(fields))
        .execute();
    },

    async removeEntry(id) {
      const deleted = await db
        .deleteFrom("decider_entries")
        .where("id", "=", id)
        .executeTakeFirst();
      return deleted.numDeletedRows > 0n;
    },

    async reorder(ids) {
      const write = async (trx: Kysely<DecidersTables>) => {
        for (const [position, id] of ids.entries()) {
          await trx.updateTable("decider_entries").set({ position }).where("id", "=", id).execute();
        }
      };
      // Join the caller's transaction when there is one.
      if (db.isTransaction) await write(db);
      else await db.transaction().execute(write);
    },

    async getStrategy() {
      const row = await db
        .selectFrom("decider_settings")
        .select("value")
        .where("key", "=", "strategy")
        .executeTakeFirst();
      const value = row?.value;
      if (value === undefined) return "ordered";
      const found = STRATEGIES.find((s) => s === value);
      if (found === undefined) throw new Error(`corrupt setting strategy: unknown value ${value}`);
      return found;
    },

    async setStrategy(s) {
      await db
        .insertInto("decider_settings")
        .values({ key: "strategy", value: s })
        .onConflict((oc) => oc.column("key").doUpdateSet({ value: s }))
        .execute();
    },

    async getParameters(mode) {
      const row = await db
        .selectFrom("decider_effort_params")
        .selectAll()
        .where("mode", "=", mode)
        .executeTakeFirst();
      return row === undefined ? undefined : parseStoredParameters(row);
    },

    async saveParameters(p) {
      const valid = validateParameters(p);
      if (!valid.ok) return valid;
      const { mode, ...fields } = parametersToRow(p);
      await db
        .insertInto("decider_effort_params")
        .values({ mode, ...fields })
        .onConflict((oc) => oc.column("mode").doUpdateSet(fields))
        .execute();
      return ok(undefined);
    },

    async getTierParameters(mode) {
      const row = await db
        .selectFrom("decider_tier_params")
        .selectAll()
        .where("mode", "=", mode)
        .executeTakeFirst();
      return row === undefined ? undefined : parseStoredTierParameters(row);
    },

    async saveTierParameters(p) {
      const valid = validateTierParameters(p);
      if (!valid.ok) return valid;
      const { mode, ...fields } = tierParametersToRow(p);
      await db
        .insertInto("decider_tier_params")
        .values({ mode, ...fields })
        .onConflict((oc) => oc.column("mode").doUpdateSet(fields))
        .execute();
      return ok(undefined);
    },

    async seed() {
      await db
        .insertInto("decider_effort_params")
        .values(EFFORT_SEED.map(parametersToRow))
        .onConflict((oc) => oc.column("mode").doNothing())
        .execute();
      await db
        .insertInto("decider_tier_params")
        .values(TIER_SEED.map(tierParametersToRow))
        .onConflict((oc) => oc.column("mode").doNothing())
        .execute();
    },

    async insertDecision(r) {
      try {
        await db.insertInto("decider_decisions").values(decisionToRow(r)).execute();
      } catch (error) {
        if (isDuplicateKey(error)) {
          return err(domainError("decision-exists", `decision ${r.id} already recorded`));
        }
        throw error;
      }
      return ok(undefined);
    },

    async findDecisionByMilestone(sessionId, milestoneId) {
      const row = await db
        .selectFrom("decider_decisions")
        .selectAll()
        .where("session_id", "=", sessionId)
        .where("milestone_id", "=", milestoneId)
        .executeTakeFirst();
      return row === undefined ? undefined : parseStoredDecision(row);
    },

    async listDecisions(changeId) {
      const rows = await db
        .selectFrom("decider_decisions")
        .selectAll()
        .where("change_id", "=", changeId)
        .orderBy("occurred_at")
        // Kysely does not type SQLite's implicit rowid, hence the raw reference.
        .orderBy(sql`rowid`)
        .execute();
      return rows.map(parseStoredDecision);
    },

    async listTuningDecisions(mode, limit) {
      if (limit <= 0) return [];
      // One snapshot, so the effort set matches the session window; join the caller's transaction.
      const read = async (trx: Kysely<DecidersTables>) => {
        const latestSessions = () =>
          trx
            .selectFrom("decider_decisions")
            .selectAll()
            .select(sql<number>`rowid`.as("row_id"))
            .where("kind", "=", "session")
            .where("mode", "=", mode)
            .orderBy("occurred_at", "desc")
            .orderBy(sql`rowid`, "desc")
            .limit(limit);
        const sessions = await latestSessions().execute();
        const efforts = await trx
          .selectFrom("decider_decisions")
          .selectAll()
          .select(sql<number>`rowid`.as("row_id"))
          .where("kind", "=", "effort")
          .where(
            "session_id",
            "in",
            trx
              .selectFrom(latestSessions().as("latest"))
              .select("latest.session_id")
              .where("latest.session_id", "is not", null),
          )
          .execute();
        return [...sessions, ...efforts]
          .toSorted((a, b) =>
            a.occurred_at === b.occurred_at
              ? a.row_id - b.row_id
              : a.occurred_at < b.occurred_at
                ? -1
                : 1,
          )
          .map(parseStoredDecision);
      };
      return db.isTransaction ? read(db) : db.transaction().execute(read);
    },
  };
}
