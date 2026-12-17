import { ok, type RequestId } from "@livespec/contracts";
import type { NewEffect } from "@livespec/store";
import { answerDecision, type DecisionAnswer } from "../domain/decision.ts";
import type { Finding } from "../domain/finding.ts";
import type { UnitFileSet } from "../domain/route.ts";
import { readRepo, type ReviewsServiceDeps } from "./deps.ts";
import { nowIso, runWrite } from "./run-command.ts";

export const FOLLOW_UP_EFFECT = "reviews.follow-up";

/** The outbox effect that records the answers the event handler could not. */
export const RESUME_EFFECT = "reviews.resume";

/** The outbox effect that creates the follow-up work of an answered decision. */
export const followUpEffect = (finding: Finding): NewEffect => ({
  kind: FOLLOW_UP_EFFECT,
  idempotencyKey: `finding:${finding.id}`,
  payload: { findingId: finding.id },
});

async function unitsFor(
  deps: ReviewsServiceDeps,
  finding: Finding,
  answer: DecisionAnswer,
): Promise<readonly UnitFileSet[]> {
  return answer !== "withdrawn" && answer.option === "fix-here"
    ? deps.unitFiles.of(finding.changeId)
    : [];
}

/**
 * Records the answer or withdrawal of a finding decision in one unit; a `new-change` or
 * `shaping` answer enqueues the follow-up effect in the same unit. Returns whether anything
 * was recorded: other requests and decisions already recorded change nothing.
 */
export async function applyDecisionAnswer(
  deps: ReviewsServiceDeps,
  requestId: RequestId,
  answer: DecisionAnswer,
): Promise<boolean> {
  const done = await runWrite<boolean, never>(deps, `decision ${requestId}`, async () => {
    const repo = readRepo(deps);
    const read = await repo.findingByDecisionRequest(requestId);
    const round = read === undefined ? undefined : await repo.getRound(read.roundId);
    const units = read === undefined ? [] : await unitsFor(deps, read, answer);
    const at = nowIso(deps);
    return ok(async (unit) => {
      const current = read === undefined ? undefined : await unit.getFinding(read.id);
      const answered = current && answerDecision(current, requestId, answer, { at, units });
      if (answered === undefined || round === undefined) return ok({ value: false, touched: [] });
      await unit.updateFinding(answered.finding);
      return ok({
        value: true,
        touched: [{ changeId: round.changeId, projectId: round.projectId }],
        effects: answered.followUp ? [followUpEffect(answered.finding)] : [],
      });
    });
  });
  return done.ok && done.value;
}

/** Reads an answered request's option and notes through the port; `undefined` while open. */
export async function answerOf(
  deps: ReviewsServiceDeps,
  requestId: RequestId,
): Promise<DecisionAnswer | undefined> {
  return (await deps.decisions.answered([requestId])).get(requestId);
}

/**
 * Records every answered or withdrawn decision the subscription missed, read through
 * `FindingDecisions`; returns how many were recorded. Applying twice records nothing new.
 */
export async function resumeDecisions(deps: ReviewsServiceDeps): Promise<number> {
  const waiting = await readRepo(deps).withPendingDecision();
  const ids = waiting.flatMap((f) =>
    f.decisions.filter((d) => d.state === "pending").map((d) => d.requestId),
  );
  if (ids.length === 0) return 0;
  const answers = await deps.decisions.answered(ids);
  let recorded = 0;
  for (const [requestId, answer] of answers) {
    if (await applyDecisionAnswer(deps, requestId, answer)) recorded += 1;
  }
  return recorded;
}
