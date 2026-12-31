import {
  domainError,
  err,
  ok,
  type DomainError,
  type RequestId,
  type ShapingId,
  type Span,
} from "@livespec/contracts";
import { publishAfterCommit } from "@livespec/contracts/app";
import { decideAnswer, type AnswerInput } from "../domain/answer.ts";
import { contentVersion } from "../domain/content-version.ts";
import type { Decision, Facts } from "../domain/decision.ts";
import type { EvidenceResolution, Request, RequestError } from "../domain/request.ts";
import { decideRequestChanges, type ChangesInput } from "../domain/rounds.ts";
import { factsOf, unitRepo, type RequestUnit, type UserAnswersDeps } from "./deps.ts";
import { clearDraft } from "./draft.ts";
import type { ReviewApproval, ReviewedShaping } from "./ports.ts";
import { notFound, writeOutcome, type RequestResult } from "./run-command.ts";

/** Thrown inside the transaction to roll it back; the command answers with `refusal`. */
class ReviewRefused extends Error {
  constructor(readonly refusal: RequestError) {
    super(refusal.message);
  }
}

const shapingRefused = ({ code, message, details }: DomainError<string>): RequestError =>
  domainError("shaping-refused", message, {
    code,
    ...(details === undefined ? {} : { details }),
  });

function approvalRefusal(approval: ReviewApproval): RequestError | undefined {
  if (approval.kind === "approved") return undefined;
  if (approval.kind === "refused") return shapingRefused(approval.error);
  return domainError("stale", "a name shown for a change is taken", { reason: "names" });
}

type ReviewCommand = Readonly<{
  /** Pure decision on the request read in the transaction. */
  decide(request: Request, version: string, f: Facts): Decision;
  /** Carries the decision out on the Shaping; the refusal of the answer when it cannot. */
  apply(
    shaping: ReviewedShaping,
    req: { shapingId: ShapingId; requestId: RequestId },
  ): Promise<RequestError | undefined>;
}>;

function reviewedShapingId({ id, subject }: Request): ShapingId {
  if (subject.kind !== "shaping") throw new Error(`review ${id} is not about a Shaping`);
  return subject.shapingId;
}

/** The content version of a review, whose only evidence is its Shaping at `current`. */
function reviewVersion(request: Request, current: number | undefined): string {
  const evidence = request.content.evidence.map((reference): EvidenceResolution => {
    if (current === undefined) return { reference, status: "missing" };
    const status = current === reference.version ? "current" : "changed";
    return { reference, status, currentVersion: current };
  });
  return contentVersion(request.revision, evidence);
}

/** Decides, applies the decision to the Shaping, then writes the request, all in `unit`. */
async function decideInUnit(
  deps: UserAnswersDeps,
  span: Span,
  id: RequestId,
  command: ReviewCommand,
  unit: RequestUnit,
  shaping: ReviewedShaping,
): Promise<RequestResult<Request>> {
  const repo = unitRepo(deps, unit);
  const before = await repo.get(id);
  if (before === undefined) return notFound(id);
  span.setAttribute("project.id", before.projectId);
  const shapingId = reviewedShapingId(before);
  const version = reviewVersion(before, await shaping.version(shapingId));
  const decision = command.decide(before, version, factsOf(deps));
  if (!decision.ok) return decision;
  const refusal = await command.apply(shaping, { shapingId, requestId: id });
  if (refusal !== undefined) throw new ReviewRefused(refusal);
  await writeOutcome(repo, unit, before, decision.value);
  return ok(decision.value.request);
}

/** One command on a Shaping review; publishes and clears the draft after commit. */
async function runReview(
  deps: UserAnswersDeps,
  span: Span,
  id: RequestId,
  command: ReviewCommand,
): Promise<RequestResult<Request>> {
  try {
    const { value, events } = await deps.reviewedShapings.transact((unit, shaping) =>
      decideInUnit(deps, span, id, command, unit, shaping),
    );
    await publishAfterCommit(deps.bus, events, deps.logger);
    if (value.ok) await clearDraft(deps, value.value);
    return value;
  } catch (error) {
    if (error instanceof ReviewRefused) return err(error.refusal);
    throw error;
  }
}

/** Answers a Shaping review and approves its Shaping, in one transaction. */
export const answerReview = (
  deps: UserAnswersDeps,
  span: Span,
  id: RequestId,
  input: AnswerInput,
): Promise<RequestResult<Request>> =>
  runReview(deps, span, id, {
    decide: (request, version, f) =>
      decideAnswer(
        request,
        input,
        { contentVersion: version, findings: undefined, conditions: undefined },
        f,
      ),
    apply: async (shaping, req) =>
      approvalRefusal(
        await shaping.approve({
          ...req,
          notes: input.notes ?? "",
          comments: input.comments ?? [],
          proposal: input.proposal,
        }),
      ),
  });

/** Closes a Shaping review and requests changes on its Shaping, in one transaction. */
export const requestReviewChanges = (
  deps: UserAnswersDeps,
  span: Span,
  id: RequestId,
  input: ChangesInput,
): Promise<RequestResult<Request>> =>
  runReview(deps, span, id, {
    decide: (request, version, f) =>
      decideRequestChanges(request, input, { contentVersion: version }, f),
    apply: async (shaping, req) => {
      const requested = await shaping.requestChanges({ ...req, note: input.notes });
      return requested.ok ? undefined : shapingRefused(requested.error);
    },
  });
