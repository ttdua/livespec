import { domainError, err, isRecord, ok, type ProjectMode } from "@livespec/contracts";
import { sql, type Kysely, type SelectQueryBuilder, type SqlBool } from "kysely";
import { EFFORT_SEED, validateParameters } from "../domain/effort-params.ts";
import { TIER_SEED, validateTierParameters } from "../domain/tier-params.ts";
import type { DeciderStrategy } from "../domain/entry.ts";
import { POLICY_SEED, validatePolicy } from "../domain/tuning/policy.ts";
import { TARGET_SEED, validateTargets } from "../domain/tuning/targets.ts";
import type { DecisionRecord } from "../domain/records.ts";
import type { DeciderStore } from "../server/ports.ts";
import {
  decisionToRow,
  entryToRow,
  parametersToRow,
  tierParametersToRow,
  triggerRows,
} from "./rows.ts";
import {
  parseStoredHistory,
  parseStoredPolicy,
  parseStoredState,
  parseStoredTarget,
} from "./parse-tuning.ts";
import { historyToRow, policyToRow, stateToRow, targetToRow } from "./tuning-rows.ts";
import {
  parseStoredDecision,
  parseStoredEntry,
  parseStoredParameters,
  parseStoredTierParameters,
} from "./parse-stored.ts";
import type { DecidersTables, DecisionsTable } from "./schema.ts";

const DUPLICATE_CODES = ["SQLITE_CONSTRAINT_PRIMARYKEY", "SQLITE_CONSTRAINT_UNIQUE"];
const STRATEGIES: readonly DeciderStrategy[] = ["ordered", "round-robin", "random"];

/** The ids of the decisions a read returned, as a subquery (no per-id bound parameter). */
type IdsOf = SelectQueryBuilder<DecidersTables, "decider_decisions", { id: string }>;

/**
 * Parses decision rows with their trigger rows, loaded in one extra query that selects by the
 * same predicate as the decision read, so the parameter count stays fixed.
 */
async function withTriggers(
  db: Kysely<DecidersTables>,
  rows: readonly DecisionsTable[],
  ids: IdsOf,
): Promise<DecisionRecord[]> {
  if (rows.length === 0) return [];
  const triggers = await db
    .selectFrom("decider_decision_triggers")
    .selectAll()
    .where("decision_id", "in", ids)
    .orderBy("position")
    .execute();
  const byDecision = Map.groupBy(triggers, (t) => t.decision_id);
  return rows.map((r) => parseStoredDecision(r, byDecision.get(r.id) ?? []));
}

/**
 * The session decisions of `mode` in the tuning window: all those at or after the oldest of the
 * latest `limit` launches (`limit` at least 1), or all of them when there are fewer launches. A
 * launch is the latest decision of a session that chose a model; a decision without a session is
 * its own launch.
 */
function tuningWindowSessions(db: Kysely<DecidersTables>, mode: ProjectMode, limit: number) {
  const windowStart = sql`(
    select occurred_at, row_id from (
      select * from (
        select d.occurred_at as occurred_at, d.rowid as row_id
        from decider_decisions as d
        where d.kind = 'session' and d.mode = ${mode} and d.answer is not 'null'
          and not exists (
            select 1 from decider_decisions as newer
            where newer.session_id = d.session_id and newer.kind = 'session'
              and newer.mode = d.mode and newer.answer is not 'null'
              and (newer.occurred_at, newer.rowid) > (d.occurred_at, d.rowid)
          )
        order by d.occurred_at desc, d.rowid desc
        limit 1 offset ${limit - 1}
      )
      union all select '', 0
    )
    order by occurred_at desc
    limit 1
  )`;
  return db
    .selectFrom("decider_decisions")
    .where("kind", "=", "session")
    .where("mode", "=", mode)
    .where(sql<SqlBool>`(occurred_at, rowid) >= ${windowStart}`);
}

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
      await db
        .insertInto("decider_tuning_targets")
        .values(TARGET_SEED.map((t) => targetToRow({ ...t, setAt: new Date(0) })))
        .onConflict((oc) => oc.columns(["mode", "kind"]).doNothing())
        .execute();
      await db
        .insertInto("decider_tuning_policy")
        .values(policyToRow(POLICY_SEED))
        .onConflict((oc) => oc.column("id").doNothing())
        .execute();
    },

    async insertDecision(r) {
      const write = async (trx: Kysely<DecidersTables>) => {
        await trx.insertInto("decider_decisions").values(decisionToRow(r)).execute();
        const triggers = triggerRows(r);
        if (triggers.length > 0) {
          await trx.insertInto("decider_decision_triggers").values(triggers).execute();
        }
      };
      try {
        // Join the caller's transaction when there is one.
        if (db.isTransaction) await write(db);
        else await db.transaction().execute(write);
      } catch (error) {
        if (isDuplicateKey(error)) {
          return err(domainError("decision-exists", `decision ${r.id} already recorded`));
        }
        throw error;
      }
      return ok(undefined);
    },

    async findDecisionsByTriggers(sessionId, ids) {
      if (ids.length === 0) return { decided: new Set<string>() };
      const hits = await db
        .selectFrom("decider_decision_triggers")
        .select(["decision_id", "trigger_id"])
        .where("session_id", "=", sessionId)
        .where("trigger_id", "in", ids)
        .execute();
      const decided = new Set(hits.map((h) => h.trigger_id));
      if (hits.length === 0) return { decided };
      const rows = await db
        .selectFrom("decider_decisions")
        .selectAll()
        .where(
          "id",
          "in",
          hits.map((h) => h.decision_id),
        )
        .orderBy("occurred_at", "desc")
        // Kysely does not type SQLite's implicit rowid, hence the raw reference.
        .orderBy(sql`rowid`, "desc")
        .limit(1)
        .execute();
      const [latest] = await withTriggers(
        db,
        rows,
        db
          .selectFrom("decider_decisions")
          .select("id")
          .where("id", "=", rows[0]?.id ?? ""),
      );
      return latest === undefined ? { decided } : { latest, decided };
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
      return withTriggers(
        db,
        rows,
        db.selectFrom("decider_decisions").select("id").where("change_id", "=", changeId),
      );
    },

    async sessionRecords(sessionId, limit) {
      const read = async (trx: Kysely<DecidersTables>) => {
        const [sessionRow] = await trx
          .selectFrom("decider_decisions")
          .selectAll()
          .where("session_id", "=", sessionId)
          .where("kind", "=", "session")
          .orderBy("occurred_at", "desc")
          // Kysely does not type SQLite's implicit rowid, hence the raw reference.
          .orderBy(sql`rowid`, "desc")
          .limit(1)
          .execute();
        const latest = await trx
          .selectFrom("decider_decisions")
          .selectAll()
          .where("session_id", "=", sessionId)
          .where("kind", "=", "effort")
          .orderBy("occurred_at", "desc")
          .orderBy(sql`rowid`, "desc")
          .limit(limit + 1)
          .execute();
        const kept = latest.slice(0, limit).toReversed();
        const scope = trx
          .selectFrom("decider_decisions")
          .select("id")
          .where(
            "id",
            "in",
            kept.map((r) => r.id),
          );
        const efforts = await withTriggers(trx, kept, scope);
        const session = sessionRow === undefined ? undefined : parseStoredDecision(sessionRow, []);
        return {
          ...(session === undefined ? {} : { session }),
          efforts,
          truncated: latest.length > limit,
        };
      };
      return db.isTransaction ? read(db) : db.transaction().execute(read);
    },

    async listTuningDecisions(mode, limit) {
      if (limit <= 0) return [];
      // One snapshot, so the effort set matches the session window; join the caller's transaction.
      const read = async (trx: Kysely<DecidersTables>) => {
        const inWindow = () => tuningWindowSessions(trx, mode, limit);
        const sessions = await inWindow()
          .selectAll()
          .select(sql<number>`rowid`.as("row_id"))
          .execute();
        const sessionIds = inWindow().select("session_id").where("session_id", "is not", null);
        const efforts = await trx
          .selectFrom("decider_decisions")
          .selectAll()
          .select(sql<number>`rowid`.as("row_id"))
          .where("kind", "=", "effort")
          .where("session_id", "in", sessionIds)
          .execute();
        const ordered = [...sessions, ...efforts].toSorted((a, b) =>
          a.occurred_at === b.occurred_at
            ? a.row_id - b.row_id
            : a.occurred_at < b.occurred_at
              ? -1
              : 1,
        );
        const scope = trx
          .selectFrom("decider_decisions")
          .select("id")
          .where((eb) =>
            eb.or([
              eb("id", "in", inWindow().select("id")),
              eb.and([eb("kind", "=", "effort"), eb("session_id", "in", sessionIds)]),
            ]),
          );
        return withTriggers(trx, ordered, scope);
      };
      return db.isTransaction ? read(db) : db.transaction().execute(read);
    },

    async getTargets() {
      const rows = await db
        .selectFrom("decider_tuning_targets")
        .selectAll()
        .orderBy("mode")
        .orderBy("kind")
        .execute();
      return rows.map(parseStoredTarget);
    },

    async saveTargets(t) {
      const valid = validateTargets(t);
      if (!valid.ok) return valid;
      const { mode, kind, ...fields } = targetToRow(t);
      await db
        .insertInto("decider_tuning_targets")
        .values({ mode, kind, ...fields })
        .onConflict((oc) => oc.columns(["mode", "kind"]).doUpdateSet(fields))
        .execute();
      return ok(undefined);
    },

    async getPolicy() {
      const row = await db.selectFrom("decider_tuning_policy").selectAll().executeTakeFirst();
      return row === undefined ? POLICY_SEED : parseStoredPolicy(row);
    },

    async savePolicy(p) {
      const valid = validatePolicy(p);
      if (!valid.ok) return valid;
      const { id, ...fields } = policyToRow(p);
      await db
        .insertInto("decider_tuning_policy")
        .values({ id, ...fields })
        .onConflict((oc) => oc.column("id").doUpdateSet(fields))
        .execute();
      return ok(undefined);
    },

    async getTuningStates() {
      const rows = await db
        .selectFrom("decider_tuning_state")
        .selectAll()
        .orderBy("parameter")
        .orderBy("mode")
        .execute();
      return rows.map(parseStoredState);
    },

    async listHistory(q) {
      let query = db.selectFrom("decider_tuning_history").selectAll();
      if (q.mode !== undefined) query = query.where("mode", "=", q.mode);
      if (q.parameter !== undefined) query = query.where("parameter", "=", q.parameter);
      const rows = await query
        .orderBy("at", "desc")
        // Kysely does not type SQLite's implicit rowid, hence the raw reference.
        .orderBy(sql`rowid`, "desc")
        .limit(Math.max(0, q.limit))
        .execute();
      return rows.map(parseStoredHistory);
    },

    async findHistory(id) {
      const row = await db
        .selectFrom("decider_tuning_history")
        .selectAll()
        .where("id", "=", id)
        .executeTakeFirst();
      return row === undefined ? undefined : parseStoredHistory(row);
    },

    async commitTuning(w) {
      if (w.effort !== undefined) {
        const valid = validateParameters(w.effort);
        if (!valid.ok) return valid;
      }
      if (w.tier !== undefined) {
        const valid = validateTierParameters(w.tier);
        if (!valid.ok) return valid;
      }
      const write = async (trx: Kysely<DecidersTables>) => {
        const inner = sqliteDeciderStore(trx);
        if (w.effort !== undefined) await inner.saveParameters(w.effort);
        if (w.tier !== undefined) await inner.saveTierParameters(w.tier);
        if (w.entries.length > 0) {
          await trx
            .insertInto("decider_tuning_history")
            .values(w.entries.map(historyToRow))
            .execute();
        }
        for (const state of w.states) {
          const { parameter, mode, ...fields } = stateToRow(state);
          await trx
            .insertInto("decider_tuning_state")
            .values({ parameter, mode, ...fields })
            .onConflict((oc) => oc.columns(["parameter", "mode"]).doUpdateSet(fields))
            .execute();
        }
      };
      // Join the caller's transaction when there is one.
      if (db.isTransaction) await write(db);
      else await db.transaction().execute(write);
      return ok(undefined);
    },
  };
}
