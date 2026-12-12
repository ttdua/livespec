import type { DomainEvent } from "@livespec/contracts";
import type { Projector } from "@livespec/store";
import type { Kysely } from "kysely";
import type { ChangeFactKind } from "../domain/facts.ts";
import type { UsageTables } from "./schema.ts";

type Db = Kysely<UsageTables>;

async function apply(db: Db, event: DomainEvent): Promise<void> {
  const at = event.occurredAt.getTime();
  const project_id = event.projectId;
  const event_id = event.id;
  const change = (kind: ChangeFactKind, changeId: string, phaseKind?: string) =>
    db
      .insertInto("usage_change_events")
      .values({
        event_id,
        project_id,
        change_id: changeId,
        kind,
        phase_kind: phaseKind ?? null,
        at,
      })
      .onConflict((oc) => oc.column("event_id").doNothing())
      .execute();

  switch (event.type) {
    case "change.created":
      await change("created", event.payload.changeId);
      return;
    case "change.phase-entered":
      await change("phase-entered", event.payload.changeId, event.payload.phaseKind);
      return;
    case "change.merged":
      await change("merged", event.payload.changeId);
      return;
    case "change.abandoned":
      await change("abandoned", event.payload.changeId);
      return;
    case "request.opened":
      await db
        .insertInto("usage_requests")
        .values({
          request_id: event.payload.requestId,
          opened_event_id: event_id,
          project_id,
          change_id: event.payload.changeId ?? null,
          kind: event.payload.kind,
          opened_at: at,
          answered_at: null,
        })
        .onConflict((oc) => oc.column("request_id").doNothing())
        .execute();
      return;
    case "request.answered":
      await db
        .updateTable("usage_requests")
        .set({ answered_at: at })
        .where("request_id", "=", event.payload.requestId)
        .where("answered_at", "is", null)
        .execute();
      return;
    case "review.finished":
      await db
        .insertInto("usage_reviews")
        .values({
          event_id,
          project_id,
          change_id: event.payload.changeId,
          unit_id: event.payload.unitId ?? null,
          phase_kind: event.payload.phaseKind,
          persona: event.payload.persona ?? null,
          round: event.payload.round,
          findings: event.payload.findings,
          at,
        })
        .onConflict((oc) => oc.column("event_id").doNothing())
        .execute();
      return;
    case "unit.attempt-finished":
      await db
        .insertInto("usage_unit_attempts")
        .values({
          event_id,
          project_id,
          change_id: event.payload.changeId,
          unit_id: event.payload.unitId,
          round: event.payload.round,
          outcome: event.payload.outcome,
          at,
        })
        .onConflict((oc) => oc.column("event_id").doNothing())
        .execute();
      return;
    case "decider.decided":
      await db
        .insertInto("usage_decisions")
        .values({
          event_id,
          project_id,
          decision: event.payload.decision,
          entry: event.payload.entry,
          failed_entries: JSON.stringify(event.payload.failedEntries),
          at,
        })
        .onConflict((oc) => oc.column("event_id").doNothing())
        .execute();
      return;
    default:
      return;
  }
}

/**
 * Records workflow facts inside the unit's transaction, in recording order, so an
 * answer recorded before its opening in the same unit finds no row and is ignored.
 */
export function createUsageFactsProjector<DB extends UsageTables>(): Projector<DB, DomainEvent> {
  return {
    name: "usage-facts",
    async project(trx, events) {
      // TypeScript cannot relate Transaction<DB> (DB extends UsageTables) to Kysely<UsageTables>; DB only adds tables.
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- generic Kysely variance limitation
      const db = trx as unknown as Db;
      for (const event of events) await apply(db, event);
    },
  };
}
