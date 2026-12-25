import { isTriggered } from "./triggered.ts";
import type { SessionRole } from "@livespec/contracts";
import { RUBRIC_VERSION } from "../rubric.ts";
import { launchDecisions } from "./launch-decisions.ts";
import type { DecisionRecord } from "../records.ts";

export type TierSample = {
  readonly score: number;
  readonly frontierOffered: boolean;
  readonly role?: SessionRole;
  readonly at: Date;
};

export type EffortSample = {
  readonly score: number;
  readonly sessionId: string;
  readonly segment: number;
  readonly at: Date;
};

const byTime = (a: DecisionRecord, b: DecisionRecord): number =>
  a.occurredAt.getTime() - b.occurredAt.getTime();

/** A session decision asked under the current rubric; a record without a version counts as 0. */
const isCurrentSessionDecision = (r: DecisionRecord): boolean =>
  r.kind === "session" && (r.rubricVersion ?? 0) === RUBRIC_VERSION;

const latest = <T>(items: readonly T[], count: number): readonly T[] =>
  count >= items.length ? items : items.slice(items.length - count);

/** The effort score of a decision an entry answered; rules decisions never carry one. */
function scoredEffort(r: DecisionRecord): number | undefined {
  return r.entry === "rules" ? undefined : r.effort?.score;
}

/** Jev's tier score, also kept for a rules decision reached with no tier to use. */
function answeredTierScore(r: DecisionRecord): number | undefined {
  if (r.tier?.tierScore === undefined) return undefined;
  return r.entry !== "rules" || r.answeredBy !== undefined ? r.tier.tierScore : undefined;
}

function toTierSample(r: DecisionRecord): readonly TierSample[] {
  const score = answeredTierScore(r);
  if (score === undefined || r.tier === undefined) return [];
  return [
    {
      score,
      frontierOffered: r.tier.offeredTiers.includes("frontier"),
      ...(r.role === undefined ? {} : { role: r.role }),
      at: r.occurredAt,
    },
  ];
}

/** One sample per session whose latest decision with a model has a scored tier; the latest `window`. */
export function tierSamples(
  records: readonly DecisionRecord[],
  window: number,
): readonly TierSample[] {
  const samples = launchDecisions(records.filter(isCurrentSessionDecision)).flatMap(toTierSample);
  return latest(samples, window);
}

/** First scored effort decision per segment; a `phase` milestone starts the next segment. */
function segmentSamples(sessionId: string, milestones: readonly DecisionRecord[]): EffortSample[] {
  const firstPerSegment = new Map<number, EffortSample>();
  let segment = 0;
  for (const r of milestones.toSorted(byTime)) {
    if (r.triggers?.some((t) => t.kind === "phase") === true) segment += 1;
    const score = scoredEffort(r);
    if (score === undefined || firstPerSegment.has(segment)) continue;
    firstPerSegment.set(segment, { score, sessionId, segment, at: r.occurredAt });
  }
  return [...firstPerSegment.values()];
}

function creationSample(session: DecisionRecord, sessionId: string): EffortSample[] {
  const score = scoredEffort(session);
  return score === undefined ? [] : [{ score, sessionId, segment: 0, at: session.occurredAt }];
}

function sessionSamples(
  session: DecisionRecord,
  milestones: readonly DecisionRecord[],
): readonly EffortSample[] {
  const sessionId = session.sessionId ?? session.id;
  const fromMilestones = segmentSamples(sessionId, milestones);
  const hasFirstSegment = fromMilestones.some((s) => s.segment === 0);
  return hasFirstSegment
    ? fromMilestones
    : [...creationSample(session, sessionId), ...fromMilestones];
}

/** Effort samples of the latest `window` sessions, one per phase segment, latest `window` kept. */
export function effortSamples(
  records: readonly DecisionRecord[],
  window: number,
): readonly EffortSample[] {
  const sessions = latest(
    launchDecisions(records.filter(isCurrentSessionDecision)).filter(
      (r) => r.sessionId !== undefined,
    ),
    window,
  );
  const milestonesOf = Map.groupBy(
    records.filter((r) => isTriggered(r) && r.sessionId !== undefined),
    (r) => r.sessionId,
  );
  const samples = sessions
    .flatMap((s) => sessionSamples(s, milestonesOf.get(s.sessionId) ?? []))
    .toSorted((a, b) => a.at.getTime() - b.at.getTime());
  return latest(samples, window);
}
