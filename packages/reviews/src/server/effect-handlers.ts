import { ok, parseId, type FindingId } from "@livespec/contracts";
import type { EffectHandler, EffectToRun } from "@livespec/store";
import {
  awaitingFollowUp,
  decisionReason,
  recordFollowUp,
  type FollowUpTarget,
} from "../domain/decision.ts";
import type { Finding, FindingDecision } from "../domain/finding.ts";
import type { Round } from "../domain/round.ts";
import { FOLLOW_UP_EFFECT, RESUME_EFFECT, resumeDecisions } from "./answers.ts";
import { findingRef } from "./decisions.ts";
import { readRepo, type ReviewsServiceDeps } from "./deps.ts";
import {
  findingText,
  HANDOFF_EFFECT,
  handoffEffects,
  handOverFindings,
  targetChangeId,
} from "./handoff.ts";
import { nowIso, runWrite } from "./run-command.ts";

type Answered = FindingDecision & { state: { answered: "new-change" | "shaping"; notes?: string } };

function findingIdOf(effect: EffectToRun): FindingId {
  const p = effect.payload;
  const raw = typeof p === "object" && p !== null && "findingId" in p ? p.findingId : undefined;
  const id = typeof raw === "string" ? parseId("finding", raw) : undefined;
  if (id?.ok !== true) throw new Error(`malformed payload for ${effect.kind}`);
  return id.value;
}

function must<T>(r: { ok: true; value: T } | { ok: false; error: { code: string } }, what: string) {
  if (!r.ok) throw new Error(`${what} failed: ${r.error.code}`);
  return r.value;
}

/** Context summary of the new change: the finding title and both reasons, nothing else. */
const summaryOf = (finding: Finding, d: Answered): string =>
  `${finding.title}\n\n${decisionReason(d.reason, d.state.notes)}`;

async function createChange(
  deps: ReviewsServiceDeps,
  finding: Finding,
  round: Round,
  d: Answered,
): Promise<FollowUpTarget> {
  const origin = await deps.changes.get(finding.changeId);
  const open = origin !== undefined && origin.stage !== "closed";
  const created = await deps.followUp.createChange({
    projectId: round.projectId,
    name: d.changeName,
    priority: origin?.priority ?? "normal",
    ...(open ? { dependsOn: finding.changeId } : { followUpOf: finding.changeId }),
    summary: summaryOf(finding, d),
    references: [findingRef(finding)],
    key: `finding:${finding.id}`,
  });
  return { kind: "new-change", changeId: must(created, "createChange") };
}

async function openShaping(
  deps: ReviewsServiceDeps,
  finding: Finding,
  round: Round,
  d: Answered,
): Promise<FollowUpTarget> {
  const opened = await deps.followUp.openShaping({
    projectId: round.projectId,
    title: d.shapingTitle,
    ref: findingRef(finding),
    content: findingText(finding),
    key: `finding:${finding.id}`,
  });
  return { kind: "needs-shaping", shapingId: must(opened, "openShaping") };
}

const isAnswered = (d: FindingDecision | undefined): d is Answered => typeof d?.state === "object";

/** Records the disposition and its handoff effect in one unit, unless the finding closed meanwhile. */
async function record(
  deps: ReviewsServiceDeps,
  finding: Finding,
  round: Round,
  target: FollowUpTarget,
): Promise<void> {
  await runWrite<undefined, never>(deps, `finding ${finding.id}`, async () => {
    const at = nowIso(deps);
    return ok(async (repo) => {
      const current = await repo.getFinding(finding.id);
      const closed = current && recordFollowUp(current, target, at);
      if (closed === undefined) return ok({ value: undefined, touched: [] });
      await repo.updateFinding(closed);
      return ok({
        value: undefined,
        touched: [{ changeId: round.changeId, projectId: round.projectId }],
        effects: handoffEffects([closed]),
      });
    });
  });
}

/**
 * Creates the change or Shaping of an answered decision and records the disposition. A closed
 * finding creates nothing. A failed creation throws, so the dispatcher retries; the creators are
 * idempotent by key.
 */
async function runFollowUp(deps: ReviewsServiceDeps, effect: EffectToRun): Promise<void> {
  const repo = readRepo(deps);
  const finding = await repo.getFinding(findingIdOf(effect));
  const decision = finding === undefined ? undefined : awaitingFollowUp(finding);
  const round = finding === undefined ? undefined : await repo.getRound(finding.roundId);
  if (finding === undefined || round === undefined || !isAnswered(decision)) return;
  const target =
    decision.state.answered === "new-change"
      ? await createChange(deps, finding, round, decision)
      : await openShaping(deps, finding, round, decision);
  await record(deps, finding, round, target);
}

/** A failing port throws, so the dispatcher retries; the handoff Input is idempotent by key. */
async function runHandoff(deps: ReviewsServiceDeps, effect: EffectToRun): Promise<void> {
  const finding = await readRepo(deps).getFinding(findingIdOf(effect));
  const changeId = finding === undefined ? undefined : targetChangeId(finding);
  if (finding === undefined || changeId === undefined) return;
  await handOverFindings(deps, changeId, [finding]);
}

export function reviewEffectHandlers(
  deps: ReviewsServiceDeps,
): Readonly<
  Record<typeof FOLLOW_UP_EFFECT | typeof RESUME_EFFECT | typeof HANDOFF_EFFECT, EffectHandler>
> {
  return {
    [HANDOFF_EFFECT]: (effect) => runHandoff(deps, effect),
    [FOLLOW_UP_EFFECT]: (effect) => runFollowUp(deps, effect),
    // A failing read throws, so the dispatcher retries it.
    [RESUME_EFFECT]: async () => {
      await resumeDecisions(deps);
    },
  };
}
