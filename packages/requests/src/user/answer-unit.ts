import { ok, type RequestId, type Span } from "@livespec/contracts";
import { publishAfterCommit } from "@livespec/contracts/app";
import type { Decision, Facts } from "../domain/decision.ts";
import type { Request } from "../domain/request.ts";
import { factsOf, unitRepo, type RequestUnit, type UserAnswersDeps } from "../server/deps.ts";
import { clearDraft } from "../server/draft.ts";
import type { AnswerChecks } from "../server/ports.ts";
import { notFound, writeOutcome, type RequestResult } from "../server/run-command.ts";

/** A decision and the write that goes with it when it is positive, given the time of the answer. */
export type Decided = Readonly<{ decision: Decision; after?: (at: Date) => Promise<void> }>;

/** Decides on the request read in the unit, reading only through `checks`. */
export type AnswerDecision = (request: Request, checks: AnswerChecks, f: Facts) => Promise<Decided>;

async function decideStored(
  deps: UserAnswersDeps,
  span: Span,
  id: RequestId,
  decide: AnswerDecision,
  unit: RequestUnit,
  checks: AnswerChecks,
): Promise<RequestResult<Request>> {
  const repo = unitRepo(deps, unit);
  const before = await repo.get(id);
  if (before === undefined) return notFound(id);
  span.setAttribute("project.id", before.projectId);
  const facts = factsOf(deps);
  const { decision, after } = await decide(before, checks, facts);
  if (!decision.ok) return decision;
  await after?.(facts.now);
  await writeOutcome(repo, unit, before, decision.value);
  return ok(decision.value.request);
}

/**
 * Loads the request, checks, decides and writes in one transaction of `answerUnits`; a refusal
 * writes nothing. After commit publishes the events and clears the draft.
 */
export async function inAnswerUnit(
  deps: UserAnswersDeps,
  span: Span,
  id: RequestId,
  decide: AnswerDecision,
): Promise<RequestResult<Request>> {
  const { value, events } = await deps.answerUnits.transact((unit, checks) =>
    decideStored(deps, span, id, decide, unit, checks),
  );
  await publishAfterCommit(deps.bus, events, deps.logger);
  if (value.ok) await clearDraft(deps, value.value);
  return value;
}
