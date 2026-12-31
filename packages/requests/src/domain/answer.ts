import { domainError, err, ok, type DomainError } from "@livespec/contracts";
import {
  DISCUSSION_KEY_PREFIX,
  advance,
  makeEvent,
  refuse,
  requireOpen,
  triggerOf,
  type Decision,
  type Facts,
  type PlannedInput,
} from "./decision.ts";
import { commentLines } from "./comments.ts";
import { requestTrigger } from "./milestone.ts";
import { gateFindingsRefusal, gateReview } from "./findings.ts";
import type { AnswerRecord, FindingsReport, InlineComment, Request } from "./request.ts";

export type AnswerInput = Readonly<{
  optionId?: string;
  ownAnswer?: string;
  notes?: string;
  comments?: readonly InlineComment[];
  /** The reviewed proposal of a Shaping review, unread. */
  proposal?: unknown;
  contentVersion: string;
}>;

/**
 * `contentVersion` is recomputed at submit. `findings` must be read for Define
 * and Plan gates; other kinds pass `undefined`. `conditions` is why a Define gate
 * cannot be approved any more; other kinds pass `undefined`.
 */
export type AnswerContext = Readonly<{
  contentVersion: string;
  findings: FindingsReport | undefined;
  conditions: DomainError<string> | undefined;
}>;

const OWN = "own";

const MISPLACED_PROPOSAL = "only a Shaping review takes a proposal";

function shapeProblem(input: AnswerInput, r: Request): string | undefined {
  if (input.optionId === undefined || input.optionId === "") return "an option is required";
  if (input.proposal !== undefined && r.kind !== "shaping-review") {
    return MISPLACED_PROPOSAL;
  }
  if (input.optionId === OWN && (input.ownAnswer ?? "").trim() === "") {
    return "an own answer needs text";
  }
  const chosen = r.content.options.find((o) => o.id === input.optionId);
  if (chosen?.requiresNotes === true && (input.notes ?? "").trim() === "") {
    return `the option ${chosen.id} needs notes`;
  }
  return undefined;
}

const knownOption = (r: Request, optionId: string): boolean =>
  r.content.options.some((o) => o.id === optionId) ||
  (optionId === OWN && r.kind === "question" && r.content.allowOwnAnswer);

const isOwn = (r: Request, optionId: string): boolean =>
  optionId === OWN && !r.content.options.some((o) => o.id === optionId);

function choiceText(r: Request, optionId: string, own: string | undefined): string {
  const label = r.content.options.find((o) => o.id === optionId)?.label;
  return label === undefined ? `Own answer: ${own ?? ""}` : `Chose: ${label}`;
}

/** The `answer` Input of an answer; a Shaping review has none, its approval ends the session. */
function answerInputs(r: Request, answer: AnswerRecord): readonly PlannedInput[] {
  if (r.kind === "shaping-review") return [];
  const text = [
    choiceText(r, answer.optionId, answer.ownAnswer),
    ...(answer.notes === "" ? [] : [`Notes: ${answer.notes}`]),
    ...commentLines(answer.comments),
  ].join("\n");
  return [
    {
      class: "answer",
      key: `${DISCUSSION_KEY_PREFIX}${r.id}:answer`,
      text,
      ...triggerOf(requestTrigger(r, r.round, "answered")),
    },
  ];
}

const conditionsRefusal = ({ code, message, details }: DomainError<string>) =>
  domainError("gate-conditions-unmet", message, {
    code,
    ...(details === undefined ? {} : { details }),
  });

/** Refusal order: invalid-answer (incl. missing notes and a proposal on another kind), request-closed, awaiting-revision, unknown-option, stale, open-findings, gate-conditions-unmet. */
export function decideAnswer(
  r: Request,
  input: AnswerInput,
  ctx: AnswerContext,
  f: Facts,
): Decision {
  const problem = shapeProblem(input, r);
  if (problem !== undefined) {
    const details = problem === MISPLACED_PROPOSAL ? { reason: "proposal" } : undefined;
    return refuse("invalid-answer", problem, details);
  }
  const optionId = input.optionId ?? "";
  const open = requireOpen(r);
  if (!open.ok) return open;
  if (open.value.awaitingRevision) {
    return refuse("awaiting-revision", "the request awaits a revision");
  }
  if (!knownOption(r, optionId)) return refuse("unknown-option", "the request has no such option");
  if (input.contentVersion !== ctx.contentVersion) {
    return refuse("stale", "the request changed since it was read");
  }
  if (gateReview(r.kind) !== undefined) {
    if (ctx.findings === undefined) {
      throw new Error(`answer of ${r.kind} ${r.id} needs the review findings`);
    }
    const refusal = gateFindingsRefusal(r.kind, ctx.findings);
    if (refusal !== undefined) return err(refusal);
  }
  if (r.kind === "define-gate" && ctx.conditions !== undefined) {
    return err(conditionsRefusal(ctx.conditions));
  }
  const answer: AnswerRecord = {
    optionId,
    ...(isOwn(r, optionId) ? { ownAnswer: input.ownAnswer ?? "" } : {}),
    notes: input.notes ?? "",
    comments: input.comments ?? [],
    at: f.now,
    actor: "user",
  };
  const request = advance(r, { state: { stage: "answered", answer } });
  return ok({
    request,
    rounds: [{ round: r.round, content: r.content, outcome: "answered", at: f.now }],
    events: [makeEvent(f, request, "request.answered", { requestId: r.id, optionId })],
    inputs: answerInputs(r, answer),
    clearDraft: true,
  });
}
