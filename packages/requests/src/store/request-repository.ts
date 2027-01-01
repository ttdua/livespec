import type { Kysely } from "kysely";
import { GATE_KIND_LIST } from "../domain/request.ts";
import type { RequestRepository } from "../server/ports.ts";
import { requestToRow, roundToRow, rowToMessage, rowToRequest, rowToRound } from "./rows.ts";
import type { RequestsTables } from "./schema.ts";

export function sqliteRequestRepository(db: Kysely<RequestsTables>): RequestRepository {
  const requests = () => db.selectFrom("request").selectAll();
  const oldestFirst = (q: ReturnType<typeof requests>) =>
    q.orderBy("opened_at", "asc").orderBy("id", "asc");

  return {
    async get(id) {
      const row = await requests().where("id", "=", id).executeTakeFirst();
      return row === undefined ? undefined : rowToRequest(row);
    },
    async byKey(projectId, key) {
      const row = await requests()
        .where("project_id", "=", projectId)
        .where("idempotency_key", "=", key)
        .executeTakeFirst();
      return row === undefined ? undefined : rowToRequest(row);
    },
    async byChangeKey(changeId, key) {
      const row = await requests()
        .where("change_id", "=", changeId)
        .where("idempotency_key", "=", key)
        .executeTakeFirst();
      return row === undefined ? undefined : rowToRequest(row);
    },
    async openGate(kind, changeId, phaseId, iteration) {
      const row = await oldestFirst(
        requests()
          .where("kind", "=", kind)
          .where("change_id", "=", changeId)
          .where("phase_id", "=", phaseId)
          .where("iteration", "=", iteration)
          .where("is_open", "=", 1),
      ).executeTakeFirst();
      return row === undefined ? undefined : rowToRequest(row);
    },
    async gates(changeId, phaseId, iteration) {
      const rows = await oldestFirst(
        requests()
          .where("kind", "in", GATE_KIND_LIST)
          .where("change_id", "=", changeId)
          .where("phase_id", "=", phaseId)
          .where("iteration", "=", iteration),
      ).execute();
      return rows.map(rowToRequest);
    },
    async insert(request, firstRound, key) {
      await db.insertInto("request").values(requestToRow(request, key)).execute();
      await db.insertInto("request_round").values(roundToRow(request.id, firstRound)).execute();
    },
    async save(request, expectedVersion) {
      const { id: _id, idempotency_key: _key, ...set } = requestToRow(request, undefined);
      const updated = await db
        .updateTable("request")
        .set(set)
        .where("id", "=", request.id)
        .where("version", "=", expectedVersion)
        .executeTakeFirst();
      return updated.numUpdatedRows !== 0n;
    },
    async putRound(id, round) {
      const { request_id: _r, round: _n, ...set } = roundToRow(id, round);
      await db
        .insertInto("request_round")
        .values(roundToRow(id, round))
        .onConflict((oc) => oc.columns(["request_id", "round"]).doUpdateSet(set))
        .execute();
    },
    async rounds(id) {
      const rows = await db
        .selectFrom("request_round")
        .selectAll()
        .where("request_id", "=", id)
        .orderBy("round", "asc")
        .execute();
      return rows.map(rowToRound);
    },
    async appendMessage(id, message) {
      const max = await db
        .selectFrom("request_message")
        .select((eb) => eb.fn.max("seq").as("seq"))
        .where("request_id", "=", id)
        .executeTakeFirst();
      const seq = (max?.seq ?? 0) + 1;
      await db
        .insertInto("request_message")
        .values({
          request_id: id,
          seq,
          author: message.author,
          text: message.text,
          at: message.at.getTime(),
        })
        .execute();
      return { ...message, seq };
    },
    async thread(id) {
      const rows = await db
        .selectFrom("request_message")
        .selectAll()
        .where("request_id", "=", id)
        .orderBy("seq", "asc")
        .execute();
      return rows.map(rowToMessage);
    },
    async listWaiting(projectId) {
      const rows = await oldestFirst(
        requests()
          .where("project_id", "=", projectId)
          .where("is_open", "=", 1)
          .where("awaiting_revision", "=", 0),
      ).execute();
      return rows.map(rowToRequest);
    },
    async listByItem(projectId, ref) {
      let q = requests().where("project_id", "=", projectId);
      if (ref.kind === "shaping") q = q.where("shaping_id", "=", ref.shapingId);
      else {
        q = q.where("change_id", "=", ref.changeId);
        if (ref.kind === "unit") q = q.where("unit_id", "=", ref.unitId);
      }
      return (await oldestFirst(q).execute()).map(rowToRequest);
    },
    async openByChange(changeId) {
      const rows = await oldestFirst(
        requests().where("change_id", "=", changeId).where("is_open", "=", 1),
      ).execute();
      return rows.map(rowToRequest);
    },
    async openBlocking(projectId) {
      const rows = await oldestFirst(
        requests()
          .where("project_id", "=", projectId)
          .where("is_open", "=", 1)
          .where("awaiting_revision", "=", 0)
          .where("blocking", "=", 1),
      ).execute();
      return rows.map(rowToRequest);
    },
  };
}
