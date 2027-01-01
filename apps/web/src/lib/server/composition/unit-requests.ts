import {
  domainError,
  err,
  ok,
  type ChangeId,
  type Clock,
  type RequestId,
  type SessionId,
  type UnitId,
} from "@livespec/contracts";
import {
  gateApprovedInUnit,
  openInUnit,
  withdrawInUnit,
  type InUnitDeps,
  type NewRequest,
  type Request,
  type RequestRepository,
} from "@livespec/requests";
import { transact } from "@livespec/store";
import type {
  PlanGuard,
  RequestAnswers,
  RequestOutcome,
  UnitRequestOpener,
  UnitRequests,
} from "@livespec/units";
import { changeIn } from "./requests-adapters.ts";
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

type About = {
  readonly changeId: ChangeId;
  readonly unitId?: UnitId;
  readonly sessionId?: SessionId;
  readonly unitVersion?: number;
};

/** The change, its current phase as the origin, and the change and unit as evidence. */
async function aboutChange(
  uow: AppUnit,
  { changeId, unitId, sessionId, unitVersion }: About,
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
  const unit: NewRequest["content"]["evidence"] =
    unitId === undefined || unitVersion === undefined
      ? []
      : [{ kind: "unit", id: unitId, version: unitVersion }];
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

/** Opens and withdraws amendment and Stuck requests through the transaction of `uow`. */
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
    withdrawStuck: (requestId, reason) => withdrawInUnit(requests, uow, requestId, reason),
  };
}

/** Whether the change's plan may be written, as the transaction of `uow` sees it. */
function guardIn(requests: InUnitDeps, uow: AppUnit): PlanGuard {
  return {
    state: async (changeId) => {
      const change = await changeIn(uow, changeId);
      if (change?.state.stage === "closed") return "closed";
      if (change?.state.stage === "started" && change.state.paused) return "paused";
      if (change?.state.stage !== "started" || change.state.phase.kind !== "plan") {
        return "left-plan";
      }
      const { phaseId, iteration } = change.state.phase;
      const approved = await gateApprovedInUnit(requests, uow, changeId, phaseId, iteration);
      return approved ? "approved" : "writable";
    },
  };
}

/** Units and their requests in one transaction of the app database, idempotent by key. */
export function unitRequestsOf(deps: UnitRequestsDeps): UnitRequests {
  return {
    transact: (work) =>
      transact(deps.store, deps.clock, (uow: AppUnit) =>
        work(uow, openerIn(deps.requests, uow), guardIn(deps.requests, uow)),
      ),
  };
}

const outcomeOf = ({ state }: Request): RequestOutcome | undefined => {
  if (state.stage === "answered") return { kind: "answered", optionId: state.answer.optionId };
  return state.stage === "withdrawn" ? { kind: "withdrawn" } : undefined;
};

/**
 * The outcomes of requests as stored; reads the requests repository, not the service. A request
 * whose read fails is reported as unread.
 */
export function requestAnswersOf(requests: Pick<RequestRepository, "get">): RequestAnswers {
  return {
    outcomes: async (ids) => {
      const ended = new Map<RequestId, RequestOutcome>();
      const unread: { requestId: RequestId; error: unknown }[] = [];
      for (const requestId of ids) {
        try {
          const request = await requests.get(requestId);
          const outcome = request && outcomeOf(request);
          if (outcome) ended.set(requestId, outcome);
        } catch (error) {
          unread.push({ requestId, error });
        }
      }
      return { ended, unread };
    },
  };
}
