import { CAPABILITY_TAGS, isOneOf, type CapabilityTag } from "@livespec/contracts";
import { storedId } from "@livespec/store";
import {
  FINDING_STATUSES,
  type Finding,
  type RelatedIssue,
  type Shaping,
  type ShapingSource,
  type ShapingStage,
  type ShapingStep,
} from "../domain/shaping.ts";
import type { FindingRow, SourceRow, StoredSource } from "../server/ports.ts";
import { corrupt, parseBrief, parseEvidence, parseOutcome } from "./stored-json.ts";
import type {
  ShapingFindingTable,
  ShapingRelatedIssueTable,
  ShapingSourceTable,
  ShapingStepTable,
  ShapingTable,
} from "./schema.ts";

const ACTORS = ["user", "agent", "application"] as const;
const STEP_KINDS = [
  "opened",
  "activated",
  "sources-added",
  "related-issues-recorded",
  "findings-recorded",
  "brief-submitted",
  "progress",
  "changes-requested",
  "approved",
  "declined",
] as const;
const RELATED_STATES = ["open", "closed"] as const;

const ms = (d: Date | undefined): number | null => (d === undefined ? null : d.getTime());

export function shapingToRow(s: Shaping, key: string | undefined): ShapingTable {
  const { state } = s;
  return {
    id: s.id,
    project_id: s.projectId,
    title: s.title,
    stage: state.stage,
    round: s.round,
    review_request_id: state.stage === "active" ? (state.review?.requestId ?? null) : null,
    pack_id: s.pin.packId,
    workflow_pack_version_id: s.pin.versionId,
    pack_number: s.pin.number,
    brief: s.brief === undefined ? null : JSON.stringify(s.brief),
    outcome: state.stage === "approved" ? JSON.stringify(state.outcome) : null,
    decline_reason: state.stage === "declined" ? state.reason : null,
    opened_at: s.openedAt.getTime(),
    activated_at: state.stage === "queued" ? null : ms(state.activatedAt),
    closed_at: state.stage === "approved" || state.stage === "declined" ? ms(state.closedAt) : null,
    updated_at: s.updatedAt.getTime(),
    version: s.version,
    idempotency_key: key ?? null,
  };
}

function stageOf(row: ShapingTable): ShapingStage {
  const owner = `shaping ${row.id}`;
  const activatedAt = row.activated_at === null ? undefined : new Date(row.activated_at);
  const closedAt = () =>
    row.closed_at === null ? corrupt(owner, "closed time") : new Date(row.closed_at);
  if (row.stage === "queued") return { stage: "queued" };
  if (row.stage === "active") {
    if (activatedAt === undefined) return corrupt(owner, "activated time");
    return {
      stage: "active",
      activatedAt,
      ...(row.review_request_id === null
        ? {}
        : { review: { requestId: storedId("request", owner, row.review_request_id) } }),
    };
  }
  if (row.stage === "approved") {
    if (activatedAt === undefined || row.outcome === null) return corrupt(owner, "approval");
    return {
      stage: "approved",
      activatedAt,
      closedAt: closedAt(),
      outcome: parseOutcome(row.outcome, owner),
    };
  }
  if (row.stage === "declined") {
    if (row.decline_reason === null) return corrupt(owner, "decline reason");
    return {
      stage: "declined",
      ...(activatedAt === undefined ? {} : { activatedAt }),
      closedAt: closedAt(),
      reason: row.decline_reason,
    };
  }
  return corrupt(owner, "stage");
}

export function rowToShaping(row: ShapingTable): Shaping {
  const owner = `shaping ${row.id}`;
  return {
    id: storedId("shaping", owner, row.id),
    projectId: storedId("project", owner, row.project_id),
    title: row.title,
    openedAt: new Date(row.opened_at),
    updatedAt: new Date(row.updated_at),
    pin: { packId: row.pack_id, versionId: row.workflow_pack_version_id, number: row.pack_number },
    round: row.round,
    ...(row.brief === null ? {} : { brief: parseBrief(row.brief, owner) }),
    state: stageOf(row),
    version: row.version,
  };
}

function sourceFields(s: ShapingSource): Pick<ShapingSourceTable, "kind" | "ref" | "title"> {
  if (s.kind === "issue") return { kind: "issue", ref: String(s.number), title: s.title };
  if (s.kind === "message") return { kind: "message", ref: s.messageId, title: null };
  return { kind: "reference", ref: s.ref, title: null };
}

export function sourceToRow(s: StoredSource, shapingId: string): ShapingSourceTable {
  return {
    content: s.content ?? null,
    tags: s.tags === undefined ? null : JSON.stringify(s.tags),
    shaping_id: shapingId,
    seq: s.seq,
    version: s.version,
    added_at: s.addedAt.getTime(),
    ...sourceFields(s),
  };
}

export const sourceRowToRow = (r: SourceRow): ShapingSourceTable => sourceToRow(r, r.shapingId);

function parseTags(raw: string, owner: string): readonly CapabilityTag[] {
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed) || !parsed.every((t) => isOneOf(CAPABILITY_TAGS, t))) {
    return corrupt(owner, "tags");
  }
  return parsed;
}

export function rowToSource(row: ShapingSourceTable): StoredSource {
  const owner = `source ${row.seq} of shaping ${row.shaping_id}`;
  const base = {
    seq: row.seq,
    addedAt: new Date(row.added_at),
    version: row.version,
    ...(row.content === null ? {} : { content: row.content }),
    ...(row.tags === null ? {} : { tags: parseTags(row.tags, owner) }),
  };
  if (row.kind === "issue") {
    const number = Number(row.ref);
    if (!Number.isInteger(number) || row.title === null) return corrupt(owner, "issue source");
    return { kind: "issue", number, title: row.title, ...base };
  }
  if (row.kind === "message") return { kind: "message", messageId: row.ref, ...base };
  if (row.kind === "reference") return { kind: "reference", ref: row.ref, ...base };
  return corrupt(owner, "source kind");
}

export const relatedToRow = (id: string, r: RelatedIssue): ShapingRelatedIssueTable => ({
  shaping_id: id,
  number: r.number,
  title: r.title,
  state: r.state,
  reason: r.reason,
});

export function rowToRelated(row: ShapingRelatedIssueTable): RelatedIssue {
  if (!isOneOf(RELATED_STATES, row.state)) {
    return corrupt(`related issue ${row.number} of shaping ${row.shaping_id}`, "state");
  }
  return { number: row.number, title: row.title, state: row.state, reason: row.reason };
}

export const findingToRow = (f: FindingRow): ShapingFindingTable => ({
  shaping_id: f.shapingId,
  seq: f.seq,
  claim: f.claim,
  status: f.status,
  evidence: JSON.stringify(f.evidence),
  round: f.round,
  recorded_at: f.recordedAt.getTime(),
});

export function rowToFinding(row: ShapingFindingTable): Finding {
  const owner = `finding ${row.seq} of shaping ${row.shaping_id}`;
  if (!isOneOf(FINDING_STATUSES, row.status)) return corrupt(owner, "status");
  return {
    seq: row.seq,
    claim: row.claim,
    status: row.status,
    evidence: parseEvidence(row.evidence, owner),
    round: row.round,
    recordedAt: new Date(row.recorded_at),
  };
}

export const stepToRow = (s: ShapingStep): ShapingStepTable => ({
  shaping_id: s.shapingId,
  seq: s.seq,
  kind: s.kind,
  at: s.at.getTime(),
  actor: s.actor,
  round: s.round,
  detail: s.detail ?? null,
});

export function rowToStep(row: ShapingStepTable): ShapingStep {
  const owner = `step ${row.seq} of shaping ${row.shaping_id}`;
  if (!isOneOf(STEP_KINDS, row.kind)) return corrupt(owner, "kind");
  if (!isOneOf(ACTORS, row.actor)) return corrupt(owner, "actor");
  return {
    shapingId: storedId("shaping", owner, row.shaping_id),
    seq: row.seq,
    kind: row.kind,
    at: new Date(row.at),
    actor: row.actor,
    round: row.round,
    ...(row.detail === null ? {} : { detail: row.detail }),
  };
}
