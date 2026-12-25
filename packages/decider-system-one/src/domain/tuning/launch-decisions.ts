import type { DecisionRecord } from "../records.ts";

/**
 * The session decisions that stand for a launch, oldest first: of each session the latest one that
 * chose a model. A session decision without a `sessionId` stands for itself; other records and
 * decisions that chose no model are dropped.
 */
export function launchDecisions(records: readonly DecisionRecord[]): readonly DecisionRecord[] {
  const chosen = records
    .filter((r) => r.kind === "session" && r.answer !== null)
    .toSorted((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime());
  const latestOf = new Map(chosen.map((r) => [r.sessionId ?? r.id, r]));
  return chosen.filter((r) => latestOf.get(r.sessionId ?? r.id) === r);
}
