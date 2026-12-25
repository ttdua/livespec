import type { ChangeId, DomainEvent, ProjectId } from "@livespec/contracts";
import { relayText, type NoticeFacts, type RelayFacts } from "../domain/texts.ts";
import type { ReportRelay } from "./orchestrator-service.ts";
import type { RelaySubmission } from "./ports.ts";

/** A `request.opened` relay names its request so the orchestrator's own requests can be skipped. */
export type OpenedRequest = Readonly<{ requestId: string; kind: string; changeId?: ChangeId }>;

/** What the orchestrator does with a domain event: wake its conversation, note it, or nothing. */
export type EventRoute =
  | Readonly<{ kind: "relay"; relay: RelaySubmission; opened?: OpenedRequest }>
  | Readonly<{ kind: "notice"; notice: NoticeFacts }>
  | Readonly<{ kind: "ignore" }>;

type Ids = Readonly<Record<string, string>>;

const IGNORE: EventRoute = { kind: "ignore" };

const notice = (event: DomainEvent, ids: Ids): EventRoute => ({
  kind: "notice",
  notice: { eventId: event.id, type: event.type, ids },
});

function relay(event: DomainEvent, facts: RelayFacts, ids: Ids): RelaySubmission {
  return {
    requestId: `relay:${event.id}`,
    text: relayText(facts),
    notice: { eventId: event.id, type: event.type, ids },
  };
}

function requestOpened(event: Extract<DomainEvent, { type: "request.opened" }>): EventRoute {
  const { requestId, kind, changeId, shapingId } = event.payload;
  const ids: Record<string, string> = { request: requestId, requestKind: kind };
  if (changeId !== undefined) ids["change"] = changeId;
  if (shapingId !== undefined) ids["shaping"] = shapingId;
  return {
    kind: "relay",
    relay: relay(
      event,
      { kind: "request-opened", requestId, requestKind: kind, changeId, shapingId },
      ids,
    ),
    opened: { requestId, kind, ...(changeId === undefined ? {} : { changeId }) },
  };
}

/** Maps a domain event to its route (D7); texts carry ids and kinds only. */
export function routeEvent(event: DomainEvent): EventRoute {
  switch (event.type) {
    case "request.opened":
      return requestOpened(event);
    case "change.merged":
    case "change.abandoned": {
      const kind = event.type === "change.merged" ? "change-merged" : "change-abandoned";
      const { changeId } = event.payload;
      return { kind: "relay", relay: relay(event, { kind, changeId }, { change: changeId }) };
    }
    case "change.started":
    case "change.paused":
    case "change.resumed":
      return notice(event, { change: event.payload.changeId });
    case "change.phase-entered": {
      const { changeId, phaseId, phaseKind } = event.payload;
      return notice(event, { change: changeId, phase: phaseId, phaseKind });
    }
    case "shaping.opened":
      return notice(event, { shaping: event.payload.shapingId });
    case "shaping.approved": {
      const { shapingId, changeIds } = event.payload;
      return notice(event, { shaping: shapingId, changes: changeIds.join(",") });
    }
    case "project.settings-changed": {
      const { version, changed } = event.payload;
      return notice(event, { version: String(version), settings: changed.join(",") });
    }
    // Events the orchestrator does not follow; a new event type must be placed here or above.
    case "project.added":
    case "project.removed":
    case "project.clone-progress":
    case "project.clone-finished":
    case "shaping.activated":
    case "shaping.declined":
    case "shaping.step-recorded":
    case "change.created":
    case "change.interrupted":
    case "change.priority-changed":
    case "change.dependencies-changed":
    case "change.phase-returned":
    case "change.session-replaced":
    case "change.step-recorded":
    case "request.answered":
    case "request.revised":
    case "request.changes-requested":
    case "request.withdrawn":
    case "verify.started":
    case "verify.output":
    case "verify.finished":
    case "review.finished":
    case "unit.attempt-finished":
    case "decider.decided":
    case "specs.exported":
    case "scouts.changed":
    case "input.queued":
    case "input.state-changed":
    case "message.routed":
    case "doc.version-created":
    case "doc.delta-changed":
    case "doc.locks-changed":
    case "pull-request.checks-changed":
    case "session.created":
    case "session.ended":
    case "session.activity":
    case "session.state-changed":
    case "chat.message-posted":
    case "units.changed":
    case "reviews.changed":
    case "forge-item.changed":
    case "shipment.changed":
    case "request.message-posted":
      break;
  }
  return IGNORE;
}

/** The relay of a change report; the summary is not copied. */
export function reportRelay(projectId: ProjectId, report: ReportRelay): RelaySubmission {
  const { reportId, changeId, kind } = report;
  return {
    requestId: `relay:${projectId}:${reportId}`,
    text: relayText({ kind: `report-${kind}`, changeId, reportId }),
    notice: {
      eventId: reportId,
      type: `report.${kind}`,
      ids: { change: changeId, report: reportId },
    },
  };
}
