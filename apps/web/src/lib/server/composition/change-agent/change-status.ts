import type { ChangeErrorCode, ChangeRow, ChangesService } from "@livespec/changes";
import {
  domainError,
  err,
  ok,
  type ChangeId,
  type DomainError,
  type ProjectId,
  type Result,
} from "@livespec/contracts";
import type { Resolver } from "@livespec/di";
import type { DurableDocs } from "@livespec/durable-docs";
import {
  allowedChangeTools,
  type ChangeStatusDetail,
  type ChangeToolState,
  type SessionBinding,
  type StatusReader,
  type SubjectStatus,
} from "@livespec/mcp";
import { formatReference, type Reference } from "@livespec/references";
import type { RequestsService } from "@livespec/requests";
import type { ScoutsService } from "@livespec/scouts";
import type { UnitsService, UnitsView } from "@livespec/units";
import {
  ChangesToken,
  DurableDocsToken,
  RequestsToken,
  ScoutsToken,
  UnitsToken,
} from "../tokens.ts";
import {
  changeDocumentReference,
  specDeltaReference,
  unitPlanReference,
} from "./draft-references.ts";
import { openRequestsOf } from "./open-requests.ts";
import { roleActions } from "./role-actions.ts";
import { readCurrentGate, startedToolState, type CurrentGate } from "./states.ts";

/** The reads behind the status of a change. */
export type ChangeStatusSources = {
  readonly changes: Pick<ChangesService, "row" | "phaseGate" | "document">;
  readonly requests: Pick<RequestsService, "listByItem" | "get" | "gateState">;
  readonly docs: Pick<DurableDocs, "draft">;
  readonly units: Pick<UnitsService, "listUnits" | "planReview">;
  readonly scouts: Pick<ScoutsService, "byTask">;
};

type Position = Readonly<{ state: ChangeToolState; gate?: CurrentGate }>;

/** The tool state of the change and, while it is started, its current gate. */
async function positionOf(
  sources: ChangeStatusSources,
  { id, state }: ChangeRow,
): Promise<Result<Position, DomainError<ChangeErrorCode>>> {
  if (state.stage !== "started") return ok({ state: { stage: state.stage } });
  const read = await readCurrentGate(sources, id, state.phase);
  if (!read.ok) return read;
  const gate = read.value;
  return ok(
    gate === undefined
      ? { state: { stage: "closed" } }
      : { state: startedToolState(state, gate), gate },
  );
}

/** Reference texts of the change document, the spec delta and the plan that exist. */
async function draftsOf(
  { changes, docs }: ChangeStatusSources,
  projectId: ProjectId,
  id: ChangeId,
  { plan, units }: UnitsView,
): Promise<readonly string[]> {
  const [document, delta] = await Promise.all([changes.document(id), docs.draft(projectId, id)]);
  const drafts: Reference[] = [];
  if (document !== undefined) drafts.push(changeDocumentReference(id, document.version));
  if (delta !== undefined) drafts.push(specDeltaReference(id, delta.revision));
  if (plan !== undefined && units.some((unit) => !unit.dropped)) {
    drafts.push(unitPlanReference(id, plan.revision));
  }
  return drafts.map(formatReference);
}

/** The gate, with why the plan needs the user while the change is in a plan phase. */
async function gateDetail(
  units: ChangeStatusSources["units"],
  id: ChangeId,
  { phaseGate, request }: CurrentGate,
): Promise<NonNullable<ChangeStatusDetail["gate"]>> {
  const detail = { required: phaseGate.required, ...request };
  if (phaseGate.phase.kind !== "plan") return detail;
  const reasons = await units.planReview(id);
  return { ...detail, reasons: reasons.map(({ code, message }) => `${code}: ${message}`) };
}

function detailOf(
  { state }: ChangeRow,
  gate: ChangeStatusDetail["gate"],
  drafts: readonly string[],
): ChangeStatusDetail {
  if (state.stage !== "started") return { paused: false, drafts };
  const detail = { iteration: state.phase.iteration, paused: state.paused, drafts };
  return gate === undefined ? detail : { ...detail, gate };
}

/** The units of the change's plan that are not dropped. */
function unitsOf({ units }: UnitsView): SubjectStatus["units"] {
  return units
    .filter((unit) => !unit.dropped)
    .map(({ id: unitId, name, status }) => ({ id: unitId, title: name, status }));
}

/**
 * The status of the change of `binding`, with the allowed actions of the caller's role; runs no
 * phase exit check. Fails with `not-found` for an unknown change, and with the changes service's
 * code when the gate of a started change cannot be read.
 */
export async function readChangeStatus(
  sources: ChangeStatusSources,
  binding: SessionBinding,
): Promise<Result<SubjectStatus, DomainError<string>>> {
  const missing = err(domainError("not-found", "the change was not found"));
  if (binding.subject.kind !== "change") return missing;
  const { id } = binding.subject;
  const found = await sources.changes.row(id);
  if (!found.ok) return missing;
  const row = found.value;
  const position = await positionOf(sources, row);
  if (!position.ok) return position;
  const { state, gate } = position.value;
  const view = await sources.units.listUnits(id);
  const detail = gate === undefined ? undefined : await gateDetail(sources.units, id, gate);
  return ok({
    subject: { kind: "change", id, title: row.name },
    phase: row.state.stage === "started" ? row.state.phase.phaseId : "",
    status: row.status.status,
    openRequests: await openRequestsOf(sources.requests, row.projectId, {
      kind: "change",
      changeId: id,
    }),
    units: unitsOf(view),
    allowedActions: await roleActions(sources.scouts, binding, "main", () =>
      allowedChangeTools(state),
    ),
    change: detailOf(row, detail, await draftsOf(sources, row.projectId, id, view)),
  });
}

/** `readChangeStatus` over the app's services, resolved at each call. */
export function changeStatusOf(r: Resolver): StatusReader {
  return {
    read: (binding) =>
      readChangeStatus(
        {
          changes: r.resolve(ChangesToken),
          requests: r.resolve(RequestsToken),
          docs: r.resolve(DurableDocsToken),
          units: r.resolve(UnitsToken),
          scouts: r.resolve(ScoutsToken),
        },
        binding,
      ),
  };
}
