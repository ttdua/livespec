import type { Effort } from "@livespec/contracts";
import type { RiskSignal } from "@livespec/decider";
import type { RiskBlock } from "./records.ts";

export type RiskFloorInput = {
  readonly level: Effort;
  readonly offered: readonly Effort[];
  readonly signals: readonly RiskSignal[];
  readonly probabilities: RiskBlock["probabilities"] | undefined;
  readonly threshold: number;
};

const ORDER: readonly Effort[] = ["low", "medium", "high", "xhigh", "max"];
const FLOOR: Effort = "high";

const rank = (e: Effort): number => ORDER.indexOf(e);

/** The lowest offered level at or above the floor, else the highest offered one. */
function floorTarget(offered: readonly Effort[]): Effort | undefined {
  const sorted = offered.toSorted((a, b) => rank(a) - rank(b));
  return sorted.find((e) => rank(e) >= rank(FLOOR)) ?? sorted.at(-1);
}

function cause(signal: boolean, answer: boolean): NonNullable<RiskBlock["floor"]>["cause"] {
  if (signal && answer) return "signal-and-answer";
  return signal ? "signal" : "answer";
}

/** Raises the level to at least `high` for a risk signal or a confident risk answer. */
export function riskFloor(i: RiskFloorInput): { level: Effort; block: RiskBlock } {
  const answer = Object.values(i.probabilities ?? {}).some((p) => p > i.threshold);
  const signal = i.signals.length > 0;
  const base: RiskBlock = {
    signals: i.signals,
    ...(i.probabilities === undefined ? {} : { probabilities: i.probabilities }),
    threshold: i.threshold,
  };
  const target = floorTarget(i.offered);
  if ((!signal && !answer) || target === undefined || rank(target) <= rank(i.level))
    return { level: i.level, block: base };
  return {
    level: target,
    block: { ...base, floor: { from: i.level, cause: cause(signal, answer) } },
  };
}
