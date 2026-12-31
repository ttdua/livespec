import type { DeliverResult, InputId, ProjectId, SessionId } from "@livespec/contracts";
import { sql, type Kysely } from "kysely";
import { TRANSFERABLE_STATES } from "../domain/rules.ts";
import type {
  Input,
  InputRef,
  InputState,
  InputTransition,
  TransitionKind,
} from "../domain/values.ts";
import { storedId } from "@livespec/store";
import { rowToInput, rowToTransition } from "./rows.ts";
import type { InputsDb } from "./schema.ts";

export type NewInputRecord = Omit<Input, "position" | "state">;

export interface InputRepository {
  /** Stores a `queued` Input; a repeated idempotency key returns the stored row unchanged. */
  insertOrGet(i: NewInputRecord): Promise<{ input: Input; added: boolean }>;
  find(id: InputId): Promise<Input | undefined>;
  /** The Input stored under the idempotency key, in any state. */
  findByKey(key: string): Promise<Input | undefined>;
  /** Position order. */
  listBySession(s: SessionId, states: readonly InputState[]): Promise<readonly Input[]>;
  /** Position order across the sessions. */
  listBySessions(
    sessions: readonly SessionId[],
    states: readonly InputState[],
  ): Promise<readonly Input[]>;
  /** Position order across the project's sessions. */
  listByProject(p: ProjectId, states: readonly InputState[]): Promise<readonly Input[]>;
  /** True if `s` has a queued Input that wakes (any class but `notice`). */
  hasQueuedWaking(s: SessionId): Promise<boolean>;
  /** Only if the Input is still `queued` for `s`. */
  markDelivered(id: InputId, s: SessionId, r: DeliverResult, at: Date): Promise<boolean>;
  /** Only `delivered` Inputs of `s`; returns those marked. */
  markRead(ids: readonly InputId[], s: SessionId, at: Date): Promise<readonly InputRef[]>;
  /** Stores `line` with the acknowledgement when given. */
  acknowledge(id: InputId, at: Date, line?: string): Promise<void>;
  /**
   * The `instruction` of `s` in state `delivered` or `read` with the lowest position. With
   * `keyPrefixes`, only Inputs whose idempotency key starts with one of them, taken literally; an
   * empty list matches none.
   */
  oldestUnacknowledged(s: SessionId, keyPrefixes?: readonly string[]): Promise<Input | undefined>;
  /**
   * Moves the `queued`/`delivered` Inputs of `from` to `to` as `queued`, leaving those `keep`
   * answers `true` for untouched; returns the refs of the moved ones in position order.
   */
  transfer(
    from: SessionId,
    to: SessionId,
    at: Date,
    keep?: (input: Input) => boolean,
  ): Promise<readonly InputRef[]>;
  /** Sets every `delivered` Input of `s` back to `queued`; returns refs in position order. */
  requeue(s: SessionId, at: Date): Promise<readonly InputRef[]>;
  history(id: InputId): Promise<readonly InputTransition[]>;
}

/** Appends a transition with the next `seq` of the Input. Runs in the caller's transaction. */
async function appendTransition(
  db: Kysely<InputsDb>,
  id: string,
  kind: TransitionKind,
  sessionId: string,
  at: Date,
  delivery?: DeliverResult,
): Promise<void> {
  await db
    .insertInto("input_transitions")
    .values({
      input_id: id,
      seq: sql<number>`(select coalesce(max(seq), 0) + 1 from input_transitions where input_id = ${id})`,
      kind,
      session_id: sessionId,
      delivery: delivery ?? null,
      at: at.getTime(),
    })
    .execute();
}

const toRef = (r: { id: string; project_id: string }): InputRef => ({
  id: storedId("input", `input ${r.id}`, r.id),
  projectId: storedId("project", `input ${r.id}`, r.project_id),
});

const keyStartsWith = (prefix: string) =>
  sql<boolean>`substr(idempotency_key, 1, length(${prefix})) = ${prefix}`;

export function sqliteInputRepository(db: Kysely<InputsDb>): InputRepository {
  const findRowByKey = (key: string) =>
    db.selectFrom("inputs").selectAll().where("idempotency_key", "=", key).executeTakeFirst();

  const listBySessions = async (sessions: readonly SessionId[], states: readonly InputState[]) => {
    if (sessions.length === 0 || states.length === 0) return [];
    const rows = await db
      .selectFrom("inputs")
      .selectAll()
      .where("session_id", "in", [...sessions])
      .where("state", "in", [...states])
      .orderBy("position")
      .execute();
    return rows.map(rowToInput);
  };

  return {
    listBySessions,
    listBySession: (s, states) => listBySessions([s], states),

    async insertOrGet(i) {
      const inserted = await db
        .insertInto("inputs")
        .values({
          id: i.id,
          project_id: i.projectId,
          session_id: i.sessionId,
          class: i.class,
          text: i.text,
          idempotency_key: i.idempotencyKey,
          state: "queued",
          enqueued_at: i.enqueuedAt.getTime(),
        })
        .onConflict((oc) => oc.column("idempotency_key").doNothing())
        .executeTakeFirst();
      const row = await findRowByKey(i.idempotencyKey);
      if (row === undefined) throw new Error(`input ${i.id} vanished after insert`);
      const added = inserted.numInsertedOrUpdatedRows === 1n;
      if (added) await appendTransition(db, i.id, "queued", i.sessionId, i.enqueuedAt);
      return { input: rowToInput(row), added };
    },

    async find(id) {
      const row = await db.selectFrom("inputs").selectAll().where("id", "=", id).executeTakeFirst();
      return row === undefined ? undefined : rowToInput(row);
    },

    async findByKey(key) {
      const row = await findRowByKey(key);
      return row === undefined ? undefined : rowToInput(row);
    },

    async listByProject(p, states) {
      if (states.length === 0) return [];
      const rows = await db
        .selectFrom("inputs")
        .selectAll()
        .where("project_id", "=", p)
        .where("state", "in", [...states])
        .orderBy("position")
        .execute();
      return rows.map(rowToInput);
    },

    async hasQueuedWaking(s) {
      const row = await db
        .selectFrom("inputs")
        .select("id")
        .where("session_id", "=", s)
        .where("state", "=", "queued")
        .where("class", "!=", "notice")
        .limit(1)
        .executeTakeFirst();
      return row !== undefined;
    },

    async markDelivered(id, s, r, at) {
      const updated = await db
        .updateTable("inputs")
        .set({ state: "delivered" })
        .where("id", "=", id)
        .where("session_id", "=", s)
        .where("state", "=", "queued")
        .executeTakeFirst();
      if (updated.numUpdatedRows === 0n) return false;
      await appendTransition(db, id, "delivered", s, at, r);
      return true;
    },

    async markRead(ids, s, at) {
      if (ids.length === 0) return [];
      const due = await db
        .selectFrom("inputs")
        .select(["id", "project_id"])
        .where("id", "in", [...ids])
        .where("session_id", "=", s)
        .where("state", "=", "delivered")
        .orderBy("position")
        .execute();
      const marked = due.map(toRef);
      for (const { id } of marked) {
        await db
          .updateTable("inputs")
          .set({ state: "read" })
          .where("id", "=", id)
          .where("session_id", "=", s)
          .where("state", "=", "delivered")
          .execute();
        await appendTransition(db, id, "read", s, at);
      }
      return marked;
    },

    async oldestUnacknowledged(s, keyPrefixes) {
      if (keyPrefixes?.length === 0) return undefined;
      let query = db
        .selectFrom("inputs")
        .selectAll()
        .where("session_id", "=", s)
        .where("class", "=", "instruction")
        .where("state", "in", ["delivered", "read"])
        .orderBy("position")
        .limit(1);
      if (keyPrefixes !== undefined) {
        query = query.where((eb) => eb.or(keyPrefixes.map(keyStartsWith)));
      }
      const row = await query.executeTakeFirst();
      return row === undefined ? undefined : rowToInput(row);
    },

    async acknowledge(id, at, line) {
      const row = await db
        .selectFrom("inputs")
        .select("session_id")
        .where("id", "=", id)
        .executeTakeFirst();
      if (row === undefined) return;
      const updated = await db
        .updateTable("inputs")
        .set({ state: "acknowledged", ...(line === undefined ? {} : { ack_line: line }) })
        .where("id", "=", id)
        .where("state", "in", ["delivered", "read"])
        .executeTakeFirst();
      if (updated.numUpdatedRows === 0n) return;
      await appendTransition(db, id, "acknowledged", row.session_id, at);
    },

    async transfer(from, to, at, keep) {
      const rows = await db
        .selectFrom("inputs")
        .selectAll()
        .where("session_id", "=", from)
        .where("state", "in", [...TRANSFERABLE_STATES])
        .orderBy("position")
        .execute();
      const moving = keep === undefined ? rows : rows.filter((row) => !keep(rowToInput(row)));
      for (const { id } of moving) {
        await db
          .updateTable("inputs")
          .set({ session_id: to, state: "queued" })
          .where("id", "=", id)
          .execute();
        await appendTransition(db, id, "transferred", to, at);
      }
      return moving.map(toRef);
    },

    async requeue(s, at) {
      const rows = await db
        .selectFrom("inputs")
        .select(["id", "project_id"])
        .where("session_id", "=", s)
        .where("state", "=", "delivered")
        .orderBy("position")
        .execute();
      for (const { id } of rows) {
        await db
          .updateTable("inputs")
          .set({ state: "queued" })
          .where("id", "=", id)
          .where("state", "=", "delivered")
          .execute();
        await appendTransition(db, id, "requeued", s, at);
      }
      return rows.map(toRef);
    },

    async history(id) {
      const rows = await db
        .selectFrom("input_transitions")
        .selectAll()
        .where("input_id", "=", id)
        .orderBy("seq")
        .execute();
      return rows.map(rowToTransition);
    },
  };
}
