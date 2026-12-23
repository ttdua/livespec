import { sqliteChangeRepositories, type ChangeUnit } from "@livespec/changes";
import {
  domainError,
  err,
  ok,
  type ChangeId,
  type Clock,
  type SessionId,
  type UnitId,
} from "@livespec/contracts";
import { openInUnit, type InUnitDeps, type NewRequest } from "@livespec/requests";
import { transact } from "@livespec/store";
import type { UnitRequestOpener, UnitRequests } from "@livespec/units";
import type { AppUnit } from "./shapings-adapters.ts";
import type { Store } from "./tokens.ts";

export type UnitRequestsDeps = {
  readonly store: Store;
  readonly clock: Clock;
  readonly requests: InUnitDeps;
};

type AmendmentRequest = Parameters<UnitRequestOpener["openAmendment"]>[0];
type StuckRequest = Parameters<UnitRequestOpener["raiseStuck"]>[0];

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

const changeIn = (unit: ChangeUnit, id: ChangeId) => sqliteChangeRepositories(unit.trx).get(id);

type About = {
  readonly changeId: ChangeId;
  readonly unitId?: UnitId;
  readonly sessionId?: SessionId;
  readonly planVersion: number;
};

/** The change, its current phase as the origin, and the change and unit as evidence. */
async function aboutChange(
  uow: AppUnit,
  { changeId, unitId, sessionId, planVersion }: About,
): Promise<
  | {
      subject: NewRequest["subject"];
      origin: NonNullable<NewRequest["origin"]>;
      evidence: NewRequest["content"]["evidence"];
    }
  | undefined
> {
  const change = await changeIn(uow, changeId);
  if (change?.state.stage !== "started") return undefined;
  const { phaseId, kind, iteration } = change.state.phase;
  // A unit is indexed at its plan's version (see `unitItemSource`).
  const unit: NewRequest["content"]["evidence"] =
    unitId === undefined ? [] : [{ kind: "unit", id: unitId, version: planVersion }];
  return {
    subject: { kind: "change", changeId, ...(unitId === undefined ? {} : { unitId }) },
    origin: {
      phaseId,
      phaseKind: kind,
      iteration,
      ...(unitId === undefined ? {} : { unitId }),
      ...(sessionId === undefined ? {} : { sessionId }),
    },
    evidence: [{ kind: "change", id: changeId, version: change.version }, ...unit],
  };
}

async function amendmentOf(uow: AppUnit, req: AmendmentRequest): Promise<NewRequest | undefined> {
  const about = await aboutChange(uow, req);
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

async function stuckOf(uow: AppUnit, req: StuckRequest): Promise<NewRequest | undefined> {
  const about = await aboutChange(uow, req);
  if (about === undefined) return undefined;
  return {
    projectId: req.projectId,
    kind: "stuck",
    subject: about.subject,
    origin: about.origin,
    content: {
      ask: `Unit ${req.unitName} is stuck after ${req.rounds} fix rounds`,
      whyNow: "The unit used its fix-round budget without being done",
      evidence: about.evidence,
      options: STUCK_OPTIONS,
      ifNotAnswered: { blocking: true, onLater: "The unit stays stuck" },
    },
    key: req.key,
  };
}

/** Opens amendment and Stuck requests through the transaction of `uow`. */
function openerIn(requests: InUnitDeps, uow: AppUnit): UnitRequestOpener {
  return {
    openAmendment: async (req) => {
      const input = await amendmentOf(uow, req);
      if (input === undefined) {
        return err(domainError("invalid-request", `change ${req.changeId} is not started`));
      }
      const opened = await openInUnit(requests, uow, input);
      return opened.ok
        ? ok(opened.value.id)
        : err(domainError("invalid-request", opened.error.message));
    },
    raiseStuck: async (req) => {
      const input = await stuckOf(uow, req);
      if (input === undefined) throw new Error(`stuck request of ${req.changeId}: not started`);
      const opened = await openInUnit(requests, uow, input);
      if (!opened.ok) {
        throw new Error(`stuck request of ${req.changeId} refused: ${opened.error.code}`);
      }
      return opened.value.id;
    },
  };
}

/** Units and their requests in one transaction of the app database, idempotent by key. */
export function unitRequestsOf(deps: UnitRequestsDeps): UnitRequests {
  return {
    transact: (work) =>
      transact(deps.store, deps.clock, (uow: AppUnit) => work(uow, openerIn(deps.requests, uow))),
  };
}
