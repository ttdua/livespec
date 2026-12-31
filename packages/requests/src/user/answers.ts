import { ok, type Async, type RequestId, type Span } from "@livespec/contracts";
import { traced } from "@livespec/contracts/app";
import { decideAnswer, type AnswerContext, type AnswerInput } from "../domain/answer.ts";
import { contentVersion } from "../domain/content-version.ts";
import type { InlineComment, Request, RequestErrorCode, ThreadMessage } from "../domain/request.ts";
import { decideRequestChanges, type ChangesInput } from "../domain/rounds.ts";
import { decideDiscuss } from "../domain/thread.ts";
import { readRepo, type RequestsServiceDeps, type UserAnswersDeps } from "../server/deps.ts";
import { gateReport, resolveEvidence } from "../server/reads.ts";
import { answerReview, requestReviewChanges } from "../server/review-answers.ts";
import { noFacts, notFound, runCommand, type RequestResult } from "../server/run-command.ts";

export type UserAnswers = {
  answer(
    id: RequestId,
    input: {
      optionId?: string;
      ownAnswer?: string;
      notes?: string;
      comments?: InlineComment[];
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
async function submitVersion(deps: RequestsServiceDeps, request: Request): Promise<string> {
  const { evidence } = await resolveEvidence(deps, request);
  return contentVersion(request.revision, evidence);
}

/** Asks the conditions of a Define gate; other requests have none. */
async function gateConditions(deps: RequestsServiceDeps, request: Request) {
  const { kind, subject, projectId } = request;
  if (kind !== "define-gate" || subject.kind !== "change") return undefined;
  return deps.conditions.refusal({ projectId, changeId: subject.changeId });
}

async function answerContext(
  deps: RequestsServiceDeps,
  request: Request,
): Promise<RequestResult<AnswerContext>> {
  const version = await submitVersion(deps, request);
  return ok({
    contentVersion: version,
    findings: await gateReport(deps, request),
    conditions: await gateConditions(deps, request),
  });
}

async function answerRequest(
  deps: RequestsServiceDeps,
  span: Span,
  id: RequestId,
  input: AnswerInput,
): Promise<RequestResult<Request>> {
  const ran = await runCommand(deps, span, id, {
    gather: (read) => answerContext(deps, read),
    decide: (request, ctx, f) => decideAnswer(request, input, ctx, f),
  });
  return ran.ok ? ok(ran.value.outcome.request) : ran;
}

async function changeRequest(
  deps: RequestsServiceDeps,
  span: Span,
  id: RequestId,
  input: ChangesInput,
): Promise<RequestResult<Request>> {
  const ran = await runCommand(deps, span, id, {
    gather: async (read) => ok({ contentVersion: await submitVersion(deps, read) }),
    decide: (request, ctx, f) => decideRequestChanges(request, input, ctx, f),
  });
  return ran.ok ? ok(ran.value.outcome.request) : ran;
}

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
