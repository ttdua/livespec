import type { ChangeRepository } from "@livespec/changes";
import { domainError, err, ok, type ChangeId, type RequestId } from "@livespec/contracts";
import { parseReference } from "@livespec/references";
import type { RequestsService } from "@livespec/requests";
import {
  findingDecisionContent,
  type DecisionAnswer,
  type DecisionOption,
  type FindingDecisions,
  type ReviewRequests,
} from "@livespec/reviews";

/** Read on every call: the requests service is resolved on first use (no resolution cycle). */
type Requests = () => Pick<RequestsService, "open" | "withdraw" | "get" | "stuckAnswer">;

export type ReviewRequestsDeps = {
  readonly requests: Requests;
  readonly changes: Pick<ChangeRepository, "get">;
};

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

/** The change's current phase as the origin and the change as evidence; started changes only. */
async function aboutChange(deps: ReviewRequestsDeps, changeId: ChangeId) {
  const change = await deps.changes.get(changeId);
  if (change?.state.stage !== "started") return undefined;
  const { phaseId, kind, iteration } = change.state.phase;
  return {
    subject: { kind: "change", changeId },
    origin: { phaseId, phaseKind: kind, iteration },
    evidence: [{ kind: "change", id: changeId, version: change.version }],
    mainSession: change.state.mainSession,
  };
}

/** Review Stuck requests through the requests service, idempotent by key. */
export function reviewRequestsOf(deps: ReviewRequestsDeps): ReviewRequests {
  return {
    raiseStuck: async (req): Promise<RequestId> => {
      const about = await aboutChange(deps, req.changeId);
      if (about === undefined) throw new Error(`stuck request of ${req.changeId}: not started`);
      const opened = await deps.requests().open({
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
      });
      if (!opened.ok) {
        throw new Error(`stuck request of ${req.changeId} refused: ${opened.error.code}`);
      }
      return opened.value.id;
    },
    stuckAnswer: async (changeId, id) => {
      const answer = await deps.requests().stuckAnswer(changeId, id);
      if (answer === "pending") return "pending";
      return answer === "allowing" ? "continue" : "not-continue";
    },
  };
}

const isDecisionOption = (id: string): id is DecisionOption =>
  id === "fix-here" || id === "new-change" || id === "shaping" || id === "skip";

/** The answer or withdrawal of a finding decision request; `undefined` while open or unknown. */
async function answerOf(requests: Requests, id: RequestId): Promise<DecisionAnswer | undefined> {
  const found = await requests().get(id);
  if (!found.ok) return undefined;
  const state = found.value.state;
  if (state.stage === "withdrawn") return "withdrawn";
  if (state.stage !== "answered" || !isDecisionOption(state.answer.optionId)) return undefined;
  const notes = state.answer.notes;
  return { option: state.answer.optionId, ...(notes === "" ? {} : { notes }) };
}

/** The finding reference as request evidence; `undefined` when it is not one. */
function findingEvidence(findingRef: string) {
  const parsed = parseReference(findingRef);
  return parsed.ok && parsed.value.kind === "finding" ? parsed.value : undefined;
}

/** Finding decision `scope-decision` requests through the requests service. */
export function findingDecisionsOf(deps: ReviewRequestsDeps): FindingDecisions {
  return {
    open: async (req) => {
      const about = await aboutChange(deps, req.changeId);
      const finding = findingEvidence(req.findingRef);
      if (about === undefined || finding === undefined) {
        return err(domainError("invalid-request", `change ${req.changeId} is not started`));
      }
      const { asker, kind, ...content } = findingDecisionContent(req, about.mainSession);
      const opened = await deps.requests().open({
        projectId: req.projectId,
        kind,
        subject: about.subject,
        origin: about.origin,
        ...(asker === undefined ? {} : { asker }),
        content: { ...content, evidence: [finding, ...about.evidence] },
        key: req.key,
      });
      return opened.ok
        ? ok(opened.value.id)
        : err(domainError("invalid-request", opened.error.message));
    },
    withdraw: async (id, reason) => {
      const withdrawn = await deps.requests().withdraw(id, reason);
      // An answered or withdrawn request needs nothing more.
      if (!withdrawn.ok && withdrawn.error.code !== "request-closed") {
        throw new Error(`withdraw ${id}: ${withdrawn.error.code}`);
      }
    },
    answered: async (ids) => {
      const answers = new Map<RequestId, DecisionAnswer>();
      for (const id of ids) {
        const answer = await answerOf(deps.requests, id);
        if (answer !== undefined) answers.set(id, answer);
      }
      return answers;
    },
  };
}
