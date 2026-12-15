import { isTriggered } from "./triggered.ts";
import type { DecisionRecord } from "../records.ts";
import { roundTo } from "./round.ts";
import type { TuningPolicy } from "./types.ts";

export type FlipFlop = { readonly share: number; readonly count: number };

/** Trigger effort decisions an entry answered, oldest first. */
function answeredMilestones(records: readonly DecisionRecord[]): readonly DecisionRecord[] {
  return records
    .filter((r) => isTriggered(r) && r.entry !== "rules" && r.effort !== undefined)
    .toSorted((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime());
}

function flipFlopsOf(decisions: readonly DecisionRecord[]): FlipFlop {
  const perSession = Map.groupBy(decisions, (r) => r.sessionId);
  let triples = 0;
  let flips = 0;
  for (const group of perSession.values()) {
    const levels = group.map((r) => r.effort?.level);
    for (let i = 2; i < levels.length; i += 1) {
      triples += 1;
      if (levels[i] === levels[i - 2] && levels[i] !== levels[i - 1]) flips += 1;
    }
  }
  return { share: triples === 0 ? 0 : (flips * 100) / triples, count: decisions.length };
}

/** Share (percent) of A→B→A triples over the latest `window` answered milestone decisions. */
export function flipFlopShare(records: readonly DecisionRecord[], window: number): FlipFlop {
  return flipFlopsOf(answeredMilestones(records).slice(-window));
}

/** The same share over the answered milestone decisions after `at`. */
export function flipFlopShareAfter(records: readonly DecisionRecord[], at: Date): FlipFlop {
  return flipFlopsOf(answeredMilestones(records).filter((r) => r.occurredAt > at));
}

/** The margin raised by one step, capped at `marginMax`, to 2 decimals. */
export function nextMargin(current: number, policy: TuningPolicy): number {
  return roundTo(Math.min(current + policy.marginStep, Math.max(current, policy.marginMax)), 2);
}
