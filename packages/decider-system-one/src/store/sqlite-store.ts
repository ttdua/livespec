import { domainError, err, ok } from "@livespec/contracts";
import type { Kysely } from "kysely";
import { EFFORT_SEED, validateParameters } from "../domain/effort-params.ts";
import type { DeciderStrategy } from "../domain/entry.ts";
import type { DeciderStore } from "../server/ports.ts";
import { decisionToRow, entryToRow, parametersToRow } from "./rows.ts";
import { parseStoredDecision, parseStoredEntry, parseStoredParameters } from "./parse-stored.ts";
import type { DecidersTables } from "./schema.ts";

const DUPLICATE_CODES = ["SQLITE_CONSTRAINT_PRIMARYKEY", "SQLITE_CONSTRAINT_UNIQUE"];
const STRATEGIES: readonly DeciderStrategy[] = ["ordered", "round-robin", "random"];

/** True when the error is a primary-key or unique violation, the duplicate-row case. */
function isDuplicateKey(error: unknown): boolean {
  return (
    error instanceof Error && DUPLICATE_CODES.includes((error as { code?: string }).code ?? "")
  );
}

export function sqliteDeciderStore(db: Kysely<DecidersTables>): DeciderStore {
  return {
    async listEntries() {
      const rows = await db
        .selectFrom("decider_entries")
        .selectAll()
        .orderBy("position")
        // Kysely does not type SQLite's implicit rowid, hence the cast.
        .orderBy((eb) => eb.ref("rowid" as never))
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

    async seed() {
      await db
        .insertInto("decider_effort_params")
        .values(EFFORT_SEED.map(parametersToRow))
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
        // Kysely does not type SQLite's implicit rowid, hence the cast.
        .orderBy((eb) => eb.ref("rowid" as never))
        .execute();
      return rows.map(parseStoredDecision);
    },
  };
}
