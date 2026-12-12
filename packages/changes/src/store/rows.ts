import {
  idOf,
  isOneOf,
  isRecord,
  PHASE_KINDS,
  PRIORITIES,
  type PhaseKind,
} from "@livespec/contracts";
import {
  ACTORS,
  STEP_KINDS,
  type Change,
  type ChangeState,
  type ContextPackage,
  type PackPin,
  type PhasePosition,
  type TimelineStep,
} from "../domain/change.ts";
import type { ChangeStepTable, ChangeTable } from "./schema.ts";

type Json = Readonly<Record<string, unknown>>;

function corrupt(id: string, what: string): never {
  throw new Error(`corrupt ${what} for change ${id}`);
}

function record(id: string, what: string, value: unknown): Json {
  return isRecord(value) ? value : corrupt(id, what);
}

function str(id: string, what: string, value: unknown): string {
  return typeof value === "string" ? value : corrupt(id, what);
}

function int(id: string, what: string, value: unknown): number {
  return typeof value === "number" && Number.isInteger(value) ? value : corrupt(id, what);
}

function strings(id: string, what: string, value: unknown): readonly string[] {
  if (!Array.isArray(value)) return corrupt(id, what);
  return value.map((x: unknown) => (typeof x === "string" ? x : corrupt(id, what)));
}

function parseJson(id: string, what: string, text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return corrupt(id, what);
  }
}

function phaseKind(id: string, what: string, value: unknown): PhaseKind {
  return isOneOf(PHASE_KINDS, value) ? value : corrupt(id, what);
}

function pinOf(id: string, value: unknown): PackPin {
  const o = record(id, "state.pin", value);
  return {
    packId: str(id, "state.pin.packId", o["packId"]),
    versionId: str(id, "state.pin.versionId", o["versionId"]),
    number: int(id, "state.pin.number", o["number"]),
  };
}

function positionOf(id: string, value: unknown): PhasePosition {
  const o = record(id, "state.phase", value);
  return {
    phaseId: str(id, "state.phase.phaseId", o["phaseId"]),
    kind: phaseKind(id, "state.phase.kind", o["kind"]),
    iteration: int(id, "state.phase.iteration", o["iteration"]),
  };
}

function iterationsOf(id: string, value: unknown): Readonly<Record<string, number>> {
  const o = record(id, "state.phaseIterations", value);
  const out: Record<string, number> = {};
  for (const [key, n] of Object.entries(o)) out[key] = int(id, "state.phaseIterations", n);
  return out;
}

function bool(id: string, what: string, value: unknown): boolean {
  return typeof value === "boolean" ? value : corrupt(id, what);
}

/** Dates are epoch milliseconds in storage. */
export function stateToJson(state: ChangeState): string {
  switch (state.stage) {
    case "not-started":
      return JSON.stringify(state);
    case "started":
      return JSON.stringify({ ...state, startedAt: state.startedAt.getTime() });
    case "closed":
      return JSON.stringify({
        ...state,
        ...(state.startedAt === undefined ? {} : { startedAt: state.startedAt.getTime() }),
        closedAt: state.closedAt.getTime(),
      });
  }
}

export function parseState(id: string, text: string): ChangeState {
  const o = record(id, "state", parseJson(id, "state", text));
  switch (o["stage"]) {
    case "not-started":
      return { stage: "not-started" };
    case "started": {
      const session = o["mainSession"];
      return {
        stage: "started",
        pin: pinOf(id, o["pin"]),
        phase: positionOf(id, o["phase"]),
        paused: bool(id, "state.paused", o["paused"]),
        ...(session === undefined
          ? {}
          : { mainSession: idOf("session", str(id, "state.mainSession", session)) }),
        sessionGeneration: int(id, "state.sessionGeneration", o["sessionGeneration"]),
        startedAt: new Date(int(id, "state.startedAt", o["startedAt"])),
        changeIterations: int(id, "state.changeIterations", o["changeIterations"]),
        leftPlan: bool(id, "state.leftPlan", o["leftPlan"]),
        phaseIterations: iterationsOf(id, o["phaseIterations"]),
      };
    }
    case "closed": {
      const outcome = record(id, "state.outcome", o["outcome"]);
      const kind = outcome["kind"];
      if (kind !== "merged" && kind !== "abandoned") corrupt(id, "state.outcome");
      return {
        stage: "closed",
        outcome:
          kind === "merged"
            ? { kind, sha: str(id, "state.outcome.sha", outcome["sha"]) }
            : { kind },
        ...(o["pin"] === undefined ? {} : { pin: pinOf(id, o["pin"]) }),
        ...(o["phase"] === undefined ? {} : { phase: positionOf(id, o["phase"]) }),
        ...(o["startedAt"] === undefined
          ? {}
          : { startedAt: new Date(int(id, "state.startedAt", o["startedAt"])) }),
        closedAt: new Date(int(id, "state.closedAt", o["closedAt"])),
      };
    }
    default:
      return corrupt(id, "state");
  }
}

function parseContext(id: string, text: string): ContextPackage {
  const o = record(id, "context", parseJson(id, "context", text));
  return {
    summary: str(id, "context.summary", o["summary"]),
    references: strings(id, "context.references", o["references"]),
    notes: strings(id, "context.notes", o["notes"]),
  };
}

export function changeToRow(change: Change, key: string | undefined): ChangeTable {
  return {
    id: change.id,
    project_id: change.projectId,
    name: change.name,
    created_at: change.createdAt.getTime(),
    priority: change.priority,
    follow_up_of: change.followUpOf ?? null,
    shaping_id: change.shapingId ?? null,
    context: JSON.stringify(change.context),
    state: stateToJson(change.state),
    version: change.version,
    idempotency_key: key ?? null,
  };
}

export function rowToChange(row: ChangeTable, dependsOn: readonly string[]): Change {
  if (!isOneOf(PRIORITIES, row.priority)) return corrupt(row.id, "priority");
  return {
    id: idOf("change", row.id),
    projectId: idOf("project", row.project_id),
    name: row.name,
    createdAt: new Date(row.created_at),
    priority: row.priority,
    dependsOn: dependsOn.map((d) => idOf("change", d)),
    ...(row.follow_up_of === null ? {} : { followUpOf: idOf("change", row.follow_up_of) }),
    ...(row.shaping_id === null ? {} : { shapingId: idOf("shaping", row.shaping_id) }),
    context: parseContext(row.id, row.context),
    state: parseState(row.id, row.state),
    version: row.version,
  };
}

export function stepToRow(step: TimelineStep): ChangeStepTable {
  return {
    change_id: step.changeId,
    seq: step.seq,
    kind: step.kind,
    at: step.at.getTime(),
    actor: step.actor,
    phase_id: step.phaseId ?? null,
    phase_kind: step.phaseKind ?? null,
    iteration: step.iteration ?? null,
    reason: step.reason ?? null,
    detail: step.detail ?? null,
  };
}

export function rowToStep(row: ChangeStepTable): TimelineStep {
  const owner = `step ${row.seq} of change ${row.change_id}`;
  if (!isOneOf(STEP_KINDS, row.kind)) return corrupt(row.change_id, `${owner} kind`);
  if (!isOneOf(ACTORS, row.actor)) return corrupt(row.change_id, `${owner} actor`);
  if (row.phase_kind !== null && !isOneOf(PHASE_KINDS, row.phase_kind)) {
    return corrupt(row.change_id, `${owner} phase kind`);
  }
  return {
    changeId: idOf("change", row.change_id),
    seq: row.seq,
    kind: row.kind,
    at: new Date(row.at),
    actor: row.actor,
    ...(row.phase_id === null ? {} : { phaseId: row.phase_id }),
    ...(row.phase_kind === null ? {} : { phaseKind: row.phase_kind }),
    ...(row.iteration === null ? {} : { iteration: row.iteration }),
    ...(row.reason === null ? {} : { reason: row.reason }),
    ...(row.detail === null ? {} : { detail: row.detail }),
  };
}
