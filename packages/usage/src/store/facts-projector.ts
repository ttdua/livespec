import type { DomainEvent } from "@livespec/contracts";
import type { Projector } from "@livespec/store";
import type { Transaction } from "kysely";
import type { ChangeFactKind } from "../domain/facts.ts";
import type { UsageTables } from "./schema.ts";

type Db = Transaction<UsageTables>;

/** Sets the end of a request's waiting unless it already has one. */
const endWaiting = (db: Db, requestId: string, at: number) =>
  db
    .updateTable("usage_requests")
    .set({ answered_at: at })
    .where("request_id", "=", requestId)
    .where("answered_at", "is", null);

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
    case "request.withdrawn":
      await endWaiting(db, event.payload.requestId, at).execute();
      return;
    case "request.changes-requested":
      await endWaiting(db, event.payload.requestId, at)
        .where("kind", "=", "shaping-review")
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
      break;
    case "change.dependencies-changed":
    case "change.interrupted":
    case "change.paused":
    case "change.phase-returned":
    case "change.priority-changed":
    case "change.resumed":
    case "change.session-replaced":
    case "change.started":
    case "change.step-recorded":
    case "doc.delta-changed":
    case "doc.locks-changed":
    case "doc.version-created":
    case "request.revised":
    case "input.queued":
    case "input.state-changed":
    case "message.routed":
    case "project.added":
    case "project.removed":
    case "project.clone-finished":
    case "project.clone-progress":
    case "project.settings-changed":
    case "chat.message-posted":
    case "pull-request.checks-changed":
    case "session.created":
    case "session.activity":
    case "session.ended":
    case "session.state-changed":
    case "shaping.activated":
    case "shaping.approved":
    case "shaping.declined":
    case "shaping.opened":
    case "shaping.step-recorded":
    case "specs.exported":
    case "units.changed":
    case "reviews.changed":
    case "scouts.changed":
    case "forge-item.changed":
    case "shipment.changed":
    case "request.message-posted":
    case "verify.finished":
    case "verify.output":
    case "verify.started":
      break;
  }
}

/**
 * Records workflow facts inside the unit's transaction, in recording order, so an
 * answer recorded before its opening in the same unit finds no row and is ignored.
 */
export function createUsageFactsProjector(): Projector<UsageTables, DomainEvent> {
  return {
    name: "usage-facts",
    async project(db, events) {
      for (const event of events) await apply(db, event);
    },
  };
}
