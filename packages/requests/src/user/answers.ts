import { ok, type Async, type RequestId, type Span } from "@livespec/contracts";
import { traced } from "@livespec/contracts/app";
import { decideAnswer, type AnswerContext, type AnswerInput } from "../domain/answer.ts";
import { contentVersion } from "../domain/content-version.ts";
import { gateOrigin } from "../domain/findings.ts";
import type { InlineComment, Request, RequestErrorCode, ThreadMessage } from "../domain/request.ts";
import { decideRequestChanges, type ChangesInput } from "../domain/rounds.ts";
import { decideDiscuss } from "../domain/thread.ts";
import { readRepo, type RequestsServiceDeps, type UserAnswersDeps } from "../server/deps.ts";
import type { AnswerChecks, PreparedPlanApproval } from "../server/ports.ts";
import { gateReport, resolveEvidence } from "../server/reads.ts";
import { answerReview, requestReviewChanges } from "../server/review-answers.ts";
import { noFacts, notFound, runCommand, type RequestResult } from "../server/run-command.ts";
import { inAnswerUnit } from "./answer-unit.ts";

export type UserAnswers = {
  answer(
    id: RequestId,
    input: {
      optionId?: string;
      ownAnswer?: string;
      notes?: string;
      comments?: InlineComment[];
      /** A reviewed proposal of a Shaping review, or the edits of a Plan gate. */
      proposal?: unknown;
      contentVersion: string;
    },
  ): Async<Request, RequestErrorCode>;
  requestChanges(
    id: RequestId,
    input: { notes: string; comments?: InlineComment[]; contentVersion: string },
  ): Async<Request, RequestErrorCode>;
  discuss(id: RequestId, text: string): Async<ThreadMessage, RequestErrorCode>;
};

/** The content version at submit, from one resolver call over the request's evidence. */
async function submitVersion(checks: AnswerChecks, request: Request): Promise<string> {
  const { evidence } = await resolveEvidence(checks.evidence, request);
  return contentVersion(request.revision, evidence);
}

/** Asks the conditions of a Define gate; other requests have none. */
async function gateConditions(checks: AnswerChecks, request: Request) {
  const { kind, subject, projectId } = request;
  if (kind !== "define-gate" || subject.kind !== "change") return undefined;
  return checks.conditions.refusal({ projectId, changeId: subject.changeId });
}

/** Prepares the approval of a Plan gate with its unread edits; other requests have none. */
async function planApproval(checks: AnswerChecks, request: Request, edits: unknown) {
  if (request.kind !== "plan-gate") return undefined;
  const origin = gateOrigin(request);
  if (origin === undefined) throw new Error(`plan gate ${request.id} has no origin`);
  return checks.plans.prepare({ projectId: request.projectId, ...origin, edits });
}

async function answerContext(
  checks: AnswerChecks,
  request: Request,
  plan: PreparedPlanApproval | undefined,
): Promise<AnswerContext> {
  return {
    contentVersion: await submitVersion(checks, request),
    findings: await gateReport(checks.findings, request),
    conditions: await gateConditions(checks, request),
    ...(plan === undefined ? {} : { plan }),
  };
}

const answerRequest = (
  deps: UserAnswersDeps,
  span: Span,
  id: RequestId,
  input: AnswerInput,
): Promise<RequestResult<Request>> =>
  inAnswerUnit(deps, span, id, async (request, checks, f) => {
    const plan = await planApproval(checks, request, input.proposal);
    const context = await answerContext(checks, request, plan);
    const decision = decideAnswer(request, input, context, f);
    return plan !== undefined && "apply" in plan
      ? { decision, after: (at) => plan.apply(at) }
      : { decision };
  });

const changeRequest = (
  deps: UserAnswersDeps,
  span: Span,
  id: RequestId,
  input: ChangesInput,
): Promise<RequestResult<Request>> =>
  inAnswerUnit(deps, span, id, async (request, checks, f) => {
    const version = await submitVersion(checks, request);
    return { decision: decideRequestChanges(request, input, { contentVersion: version }, f) };
  });

type AnswerCommand<I> = (
  deps: UserAnswersDeps,
  span: Span,
  id: RequestId,
  input: I,
) => Promise<RequestResult<Request>>;

/** `review` for a stored Shaping review, `other` for every other kind; a kind never changes. */
const byKind =
  <I>(paths: { review: AnswerCommand<I>; other: AnswerCommand<I> }): AnswerCommand<I> =>
  async (deps, span, id, input) => {
    const stored = await readRepo(deps).get(id);
    if (stored === undefined) return notFound(id);
    const run = stored.kind === "shaping-review" ? paths.review : paths.other;
    return run(deps, span, id, input);
  };

const answer = byKind<AnswerInput>({ review: answerReview, other: answerRequest });
const requestChanges = byKind<ChangesInput>({
  review: requestReviewChanges,
  other: changeRequest,
});

const traceOf =
  (deps: RequestsServiceDeps) =>
  <V>(name: string, id: RequestId, run: (span: Span) => Async<V, RequestErrorCode>) =>
    traced(deps.tracer, `requests.${name}`, { "request.id": id }, run);

/** The only commands that answer a request; nothing else reaches `decideAnswer`. */
export function createUserAnswers(deps: UserAnswersDeps): UserAnswers {
  const trace = traceOf(deps);
  return {
    answer: (id, input) => trace("answer", id, (span) => answer(deps, span, id, input)),
    requestChanges: (id, input) =>
      trace("requestChanges", id, (span) => requestChanges(deps, span, id, input)),
    discuss: (id, text) =>
      trace("discuss", id, async (span) => {
        const ran = await runCommand(deps, span, id, {
          gather: noFacts,
          decide: (request, _facts, f) => decideDiscuss(request, text, f),
        });
        if (!ran.ok) return ran;
        const { message } = ran.value;
        if (message === undefined) throw new Error(`discussion of ${id} stored no message`);
        return ok(message);
      }),
  };
}
