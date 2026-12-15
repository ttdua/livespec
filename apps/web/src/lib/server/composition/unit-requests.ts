import type { Change, ChangeRepository } from "@livespec/changes";
import {
  domainError,
  err,
  ok,
  type ChangeId,
  type RequestId,
  type SessionId,
  type UnitId,
} from "@livespec/contracts";
import type { RequestsService } from "@livespec/requests";
import type { UnitRepository, UnitRequests } from "@livespec/units";

export type UnitRequestsDeps = {
  readonly requests: Pick<RequestsService, "open">;
  readonly changes: Pick<ChangeRepository, "get">;
  readonly units: Pick<UnitRepository, "plan" | "unitById">;
};

type AmendmentRequest = Parameters<UnitRequests["openAmendment"]>[0];
type StuckRequest = Parameters<UnitRequests["raiseStuck"]>[0];

const option = (id: string, label: string, consequence: string) => ({
  id,
  label,
  consequence,
  recommended: false,
});

const AMENDMENT_OPTIONS = [
  option("approve", "Approve", "The amendment is applied to the locked plan"),
  option("reject", "Reject", "The plan stays as it is"),
];

const STUCK_OPTIONS = [
  option("continue", "Continue", "The unit's fix-round budget restarts"),
  option("stop", "Stop", "The unit stays stuck until an amendment edits or drops it"),
];

/** The change, its current phase as the origin, and the change and unit as evidence. */
async function aboutChange(
  deps: UnitRequestsDeps,
  changeId: ChangeId,
  unitId: UnitId | undefined,
  sessionId?: SessionId,
) {
  const change: Change | undefined = await deps.changes.get(changeId);
  if (change?.state.stage !== "started") return undefined;
  const { phaseId, kind, iteration } = change.state.phase;
  // A unit is indexed at its plan's version (see `unitItemSource`).
  const unitVersion = (await deps.units.plan(changeId))?.version ?? 1;
  return {
    subject: { kind: "change", changeId, ...(unitId === undefined ? {} : { unitId }) },
    origin: {
      phaseId,
      phaseKind: kind,
      iteration,
      ...(unitId === undefined ? {} : { unitId }),
      ...(sessionId === undefined ? {} : { sessionId }),
    },
    evidence: [
      { kind: "change", id: changeId, version: change.version },
      ...(unitId === undefined ? [] : [{ kind: "unit", id: unitId, version: unitVersion }]),
    ],
  };
}

async function amendmentOf(deps: UnitRequestsDeps, req: AmendmentRequest) {
  const about = await aboutChange(deps, req.changeId, req.unitId, req.sessionId);
  if (about === undefined) return undefined;
  return {
    projectId: req.projectId,
    kind: "amendment",
    subject: about.subject,
    origin: about.origin,
    ...(req.sessionId === undefined ? {} : { asker: req.sessionId }),
    content: {
      ask: `Amend the locked plan: ${req.op} unit ${req.unitName}?`,
      whyNow: req.reason,
      evidence: about.evidence,
      options: AMENDMENT_OPTIONS,
      ifNotAnswered: { blocking: true, onLater: "The amendment stays pending" },
    },
    key: req.key,
  };
}

async function stuckOf(deps: UnitRequestsDeps, req: StuckRequest) {
  const about = await aboutChange(deps, req.changeId, req.unitId);
  const unit = await deps.units.unitById(req.unitId);
  if (about === undefined) return undefined;
  return {
    projectId: req.projectId,
    kind: "stuck",
    subject: about.subject,
    origin: about.origin,
    content: {
      ask: `Unit ${unit?.name ?? req.unitId} is stuck after ${req.rounds} fix rounds`,
      whyNow: "The unit used its fix-round budget without being done",
      evidence: about.evidence,
      options: STUCK_OPTIONS,
      ifNotAnswered: { blocking: true, onLater: "The unit stays stuck" },
    },
    key: req.key,
  };
}

/** Amendment and Stuck requests through the requests service, idempotent by key. */
export function unitRequestsOf(deps: UnitRequestsDeps): UnitRequests {
  return {
    openAmendment: async (req) => {
      const raw = await amendmentOf(deps, req);
      if (raw === undefined) {
        return err(domainError("invalid-request", `change ${req.changeId} is not started`));
      }
      const opened = await deps.requests.open(raw);
      return opened.ok
        ? ok(opened.value.id)
        : err(domainError("invalid-request", opened.error.message));
    },
    raiseStuck: async (req): Promise<RequestId> => {
      const raw = await stuckOf(deps, req);
      if (raw === undefined) throw new Error(`stuck request of ${req.changeId}: not started`);
      const opened = await deps.requests.open(raw);
      if (!opened.ok) {
        throw new Error(`stuck request of ${req.changeId} refused: ${opened.error.code}`);
      }
      return opened.value.id;
    },
  };
}
