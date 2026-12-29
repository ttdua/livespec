import { domainError, err, ok, type Clock, type RequestId } from "@livespec/contracts";
import { parseReference } from "@livespec/references";
import {
  openInUnit,
  withdrawInUnit,
  type InUnitDeps,
  type NewRequest,
  type RequestsService,
} from "@livespec/requests";
import {
  findingDecisionContent,
  type DecisionAnswer,
  type DecisionOption,
  type FindingDecisions,
  type ReviewRequestOpener,
  type ReviewRequests,
} from "@livespec/reviews";
import { createRoleHolders, sqliteSessionRepository } from "@livespec/session-pool/server";
import { transact } from "@livespec/store";
import { changeIn } from "./requests-adapters.ts";
import type { AppUnit } from "./shapings-adapters.ts";
import type { Store } from "./tokens.ts";

export type ReviewRequestsDeps = {
  readonly store: Store;
  readonly clock: Clock;
  readonly requests: InUnitDeps;
  /** Resolved on each call. */
  readonly answers: () => Pick<RequestsService, "stuckAnswer">;
};

type StuckRequest = Parameters<ReviewRequestOpener["raiseStuck"]>[0];
type DecisionRequest = Parameters<ReviewRequestOpener["openDecision"]>[0];

const STUCK_OPTIONS = [
  {
    id: "continue",
    label: "Continue",
    consequence: "The review round budget restarts",
    recommended: false,
  },
  {
    id: "stop",
    label: "Stop",
    consequence: "No further review round opens for this subject",
    recommended: false,
  },
];

/** The session that holds the change's main role, read through `uow`. */
function mainHolderIn(uow: AppUnit, id: StuckRequest["changeId"]) {
  const db: Store = uow.trx;
  return createRoleHolders(sqliteSessionRepository(db)).ofSubject({ kind: "change", id });
}

/** The change's current phase as the origin and the change as evidence; started changes only. */
async function aboutChange(uow: AppUnit, changeId: StuckRequest["changeId"]) {
  const change = await changeIn(uow, changeId);
  if (change?.state.stage !== "started") return undefined;
  const { phaseId, kind, iteration } = change.state.phase;
  const subject: NewRequest["subject"] = { kind: "change", changeId };
  const evidence: NewRequest["content"]["evidence"] = [
    { kind: "change", id: changeId, version: change.version },
  ];
  return {
    subject,
    origin: { phaseId, phaseKind: kind, iteration },
    evidence,
    mainSession: (await mainHolderIn(uow, changeId))?.id,
  };
}

async function stuckOf(uow: AppUnit, req: StuckRequest): Promise<NewRequest | undefined> {
  const about = await aboutChange(uow, req.changeId);
  if (about === undefined) return undefined;
  return {
    projectId: req.projectId,
    kind: "stuck",
    subject: about.subject,
    origin: about.origin,
    content: {
      ask: `Review of ${req.subject} is stuck after ${req.rounds} rounds`,
      whyNow: "The review used its round budget with findings still open",
      evidence: about.evidence,
      options: STUCK_OPTIONS,
      ifNotAnswered: { blocking: true, onLater: "No further review round opens" },
    },
    key: req.key,
  };
}

/** The finding reference as request evidence; `undefined` when it is not one. */
function findingEvidence(findingRef: string) {
  const parsed = parseReference(findingRef);
  return parsed.ok && parsed.value.kind === "finding" ? parsed.value : undefined;
}

async function decisionOf(uow: AppUnit, req: DecisionRequest): Promise<NewRequest | undefined> {
  const about = await aboutChange(uow, req.changeId);
  const finding = findingEvidence(req.findingRef);
  if (about === undefined || finding === undefined) return undefined;
  const { asker, kind, ...content } = findingDecisionContent(req, about.mainSession);
  return {
    projectId: req.projectId,
    kind,
    subject: about.subject,
    origin: about.origin,
    ...(asker === undefined ? {} : { asker }),
    content: { ...content, evidence: [finding, ...about.evidence] },
    key: req.key,
  };
}

/** Opens and withdraws Stuck and finding decision requests through the transaction of `uow`. */
function openerIn(requests: InUnitDeps, uow: AppUnit): ReviewRequestOpener {
  return {
    raiseStuck: async (req): Promise<RequestId> => {
      const input = await stuckOf(uow, req);
      if (input === undefined) throw new Error(`stuck request of ${req.changeId}: not started`);
      const opened = await openInUnit(requests, uow, input);
      if (!opened.ok) {
        throw new Error(`stuck request of ${req.changeId} refused: ${opened.error.code}`);
      }
      return opened.value.id;
    },
    openDecision: async (req) => {
      const input = await decisionOf(uow, req);
      if (input === undefined) {
        const message = `change ${req.changeId} is not started or the finding reference is invalid`;
        return err(domainError("invalid-request", message));
      }
      const opened = await openInUnit(requests, uow, input);
      return opened.ok
        ? ok(opened.value.id)
        : err(domainError("invalid-request", opened.error.message));
    },
    withdrawDecision: (id, reason) => withdrawInUnit(requests, uow, id, reason),
  };
}

/** Reviews and their requests in one transaction of the app database, idempotent by key. */
export function reviewRequestsOf(deps: ReviewRequestsDeps): ReviewRequests {
  return {
    transact: (work) =>
      transact(deps.store, deps.clock, (uow: AppUnit) => work(uow, openerIn(deps.requests, uow))),
    stuckAnswer: async (changeId, id) => {
      const answer = await deps.answers().stuckAnswer(changeId, id);
      if (answer === "pending") return "pending";
      return answer === "allowing" ? "continue" : "not-continue";
    },
  };
}

/** Resolved on each call. */
type StoredRequests = () => Pick<RequestsService, "get">;

const isDecisionOption = (id: string): id is DecisionOption =>
  id === "fix-here" || id === "new-change" || id === "shaping" || id === "skip";

/** The answer or withdrawal of a finding decision request; `undefined` while open or unknown. */
async function answerOf(
  requests: StoredRequests,
  id: RequestId,
): Promise<DecisionAnswer | undefined> {
  const found = await requests().get(id);
  if (!found.ok) return undefined;
  const state = found.value.state;
  if (state.stage === "withdrawn") return "withdrawn";
  if (state.stage !== "answered" || !isDecisionOption(state.answer.optionId)) return undefined;
  const notes = state.answer.notes;
  return { option: state.answer.optionId, ...(notes === "" ? {} : { notes }) };
}

/** The answers of finding decision requests, read from the requests service. */
export function findingDecisionsOf(requests: StoredRequests): FindingDecisions {
  return {
    answered: async (ids) => {
      const answers = new Map<RequestId, DecisionAnswer>();
      for (const id of ids) {
        const answer = await answerOf(requests, id);
        if (answer !== undefined) answers.set(id, answer);
      }
      return answers;
    },
  };
}
