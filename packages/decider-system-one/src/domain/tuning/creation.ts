import { isTriggered } from "./triggered.ts";
import type { SessionRole } from "@livespec/contracts";
import { effortBand } from "../effort-level.ts";
import { RUBRIC_VERSION } from "../rubric.ts";
import { EFFORT_RANK, type RankedEffort } from "../effort-score.ts";
import { launchDecisions } from "./launch-decisions.ts";
import type { DecisionRecord } from "../records.ts";

export type CreationPair = {
  readonly sessionId: string;
  readonly role?: SessionRole;
  readonly rubricVersion: number;
  readonly creationScore: number;
  readonly creationLevel: RankedEffort;
  readonly firstScore: number;
  readonly firstLevel: RankedEffort;
};

type Scored = { readonly score: number; readonly level: RankedEffort };

const PAIRED_ROLES: readonly SessionRole[] = ["main", "shaping"];

/** The score and the level it maps to under the cuts the decision itself stored. */
function scoredOf(r: DecisionRecord): Scored | undefined {
  const score = r.entry === "rules" ? undefined : r.effort?.score;
  if (score === undefined || r.effort === undefined) return undefined;
  return { score, level: effortBand(score, r.effort.params) };
}

const versionOf = (r: DecisionRecord): number => r.rubricVersion ?? 0;

function firstScored(milestones: readonly DecisionRecord[], version: number): Scored | undefined {
  const ordered = milestones
    .filter((m) => versionOf(m) === version)
    .toSorted((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime());
  return ordered.map(scoredOf).find((s) => s !== undefined);
}

function pairOf(
  session: DecisionRecord,
  milestones: readonly DecisionRecord[],
): readonly CreationPair[] {
  const creation = scoredOf(session);
  const first = firstScored(milestones, versionOf(session));
  if (creation === undefined || first === undefined) return [];
  return [
    {
      sessionId: session.sessionId ?? session.id,
      ...(session.role === undefined ? {} : { role: session.role }),
      rubricVersion: versionOf(session),
      creationScore: creation.score,
      creationLevel: creation.level,
      firstScore: first.score,
      firstLevel: first.level,
    },
  ];
}

/** Main and Shaping sessions with a scored creation and a scored first milestone. */
export function creationPairs(records: readonly DecisionRecord[]): readonly CreationPair[] {
  const milestonesOf = Map.groupBy(records.filter(isTriggered), (r) => r.sessionId);
  return launchDecisions(records)
    .filter(
      (r) => r.sessionId !== undefined && r.role !== undefined && PAIRED_ROLES.includes(r.role),
    )
    .flatMap((s) => pairOf(s, milestonesOf.get(s.sessionId) ?? []));
}

/** The pairs of the current rubric version: the only ones the raised and lowered shares count. */
export const currentPairs = (records: readonly DecisionRecord[]): readonly CreationPair[] =>
  creationPairs(records).filter((p) => p.rubricVersion === RUBRIC_VERSION);

function shareWhere(
  pairs: readonly CreationPair[],
  test: (p: CreationPair) => boolean,
): number | undefined {
  if (pairs.length === 0) return undefined;
  return (pairs.filter(test).length * 100) / pairs.length;
}

/** Percent of pairs whose first milestone level is above the creation level. */
export function raisedShare(pairs: readonly CreationPair[]): number | undefined {
  return shareWhere(pairs, (p) => EFFORT_RANK[p.firstLevel] > EFFORT_RANK[p.creationLevel]);
}

/** Percent of pairs whose first milestone level is below the creation level. */
export function loweredShare(pairs: readonly CreationPair[]): number | undefined {
  return shareWhere(pairs, (p) => EFFORT_RANK[p.firstLevel] < EFFORT_RANK[p.creationLevel]);
}

/** Mean of (first milestone score − creation score) per role. */
export function creationGapByRole(
  pairs: readonly CreationPair[],
): Readonly<Partial<Record<SessionRole, number>>> {
  const gaps: Partial<Record<SessionRole, number>> = {};
  const byRole = Map.groupBy(pairs, (p) => p.role);
  for (const [role, group] of byRole) {
    if (role === undefined) continue;
    gaps[role] = group.reduce((sum, p) => sum + (p.firstScore - p.creationScore), 0) / group.length;
  }
  return gaps;
}

/** The creation gap per rubric version, ordered by version. */
export function creationGapByVersion(pairs: readonly CreationPair[]): readonly {
  readonly rubricVersion: number;
  readonly byRole: Readonly<Partial<Record<SessionRole, number>>>;
}[] {
  return [...Map.groupBy(pairs, (p) => p.rubricVersion)]
    .toSorted(([a], [b]) => a - b)
    .map(([rubricVersion, group]) => ({ rubricVersion, byRole: creationGapByRole(group) }));
}
