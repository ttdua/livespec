import type { RequestKind } from "@livespec/contracts";
import { formatReference } from "@livespec/references";
import type { RequestRow } from "@livespec/requests";
import { requestKey } from "./row-keys.ts";
import type { RowActor, TimelineRow } from "./types.ts";

const TITLES: Readonly<Record<RequestKind, string>> = {
  "shaping-review": "Shaping review",
  "define-gate": "Define gate",
  "plan-gate": "Plan gate",
  "ship-gate": "Ship gate",
  question: "Question",
  stuck: "Stuck",
  amendment: "Amendment",
  "new-dependency": "New dependency",
  "scope-decision": "Scope decision",
};

const OUTCOMES = {
  open: "current",
  answered: "done",
  withdrawn: "stopped",
  "changes-requested": "returned",
} as const satisfies Readonly<Record<RequestRow["state"], TimelineRow["outcome"]>>;

/** Kinds livespec raises by itself, unless a session asked for them. */
const RAISED_BY_LIVESPEC: ReadonlySet<RequestKind> = new Set([
  "stuck",
  "amendment",
  "shaping-review",
]);

function actorOf({ answer, kind, origin }: RequestRow): RowActor {
  if (answer !== undefined) return "you";
  return origin.sessionId === undefined && RAISED_BY_LIVESPEC.has(kind) ? "livespec" : "agent";
}

/** The user's own text, else the label of the option they picked. */
export const answerText = (answer: NonNullable<RequestRow["answer"]>): string =>
  answer.ownAnswer ?? answer.label ?? answer.optionId;

function noteOf(request: RequestRow): string {
  if (request.answer !== undefined) return answerText(request.answer);
  if (request.state === "withdrawn") return "Withdrawn";
  const returned = request.state === "changes-requested" || request.awaitingRevision;
  return returned ? "Changes requested" : request.ask;
}

export function requestRow(request: RequestRow): TimelineRow {
  return {
    key: requestKey(request.id),
    kind: "request",
    title: TITLES[request.kind],
    outcome: OUTCOMES[request.state],
    note: noteOf(request),
    actor: actorOf(request),
    at: (request.answer?.at ?? request.openedAt).toISOString(),
    waiting: request.state === "open" && !request.awaitingRevision,
    reference: formatReference({ kind: "request", id: request.id, version: 1 }),
    final: request.state !== "open",
    children: [],
    units: [],
  };
}

/** `row` with requests nested under it; it waits for the user when one of them does. */
export const withChildren = (row: TimelineRow, children: readonly TimelineRow[]): TimelineRow => ({
  ...row,
  children,
  waiting: row.waiting || children.some((c) => c.waiting),
});
