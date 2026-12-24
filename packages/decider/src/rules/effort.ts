import { type Difficulty, EFFORTS, type Effort, type PhaseKind } from "@livespec/contracts";
import type { ModelRule } from "./candidate.ts";
import { RETRY_FROM_ROUND, type Work } from "./work.ts";

/** Which step of the effort rules last changed the effort. */
export type EffortRule = "work" | "risk-floor" | "fallback-move" | "clamp";

const PHASE_EFFORT: Readonly<Record<PhaseKind, Effort>> = {
  specify: "xhigh",
  plan: "xhigh",
  build: "high",
  review: "high",
  ship: "high",
};

const DIFFICULTY_EFFORT: Readonly<Record<Difficulty, Effort>> = {
  low: "medium",
  medium: "high",
  high: "xhigh",
};

const FIXED_EFFORT: Readonly<Record<"scout" | "shaping" | "reviewer" | "verifier", Effort>> = {
  scout: "high",
  shaping: "xhigh",
  reviewer: "high",
  verifier: "high",
};

const FALLBACK_RULES: ReadonlySet<ModelRule> = new Set(["tier-down", "below-threshold"]);

const rank = (effort: Effort): number => EFFORTS.indexOf(effort);

/** Base effort of the work, before the adjustments and the clamp. */
export function workEffort(work: Work): Effort {
  if (work.kind === "main") return PHASE_EFFORT[work.phase];
  if (work.kind === "implementer") {
    return work.fixRound >= RETRY_FROM_ROUND ? "xhigh" : DIFFICULTY_EFFORT[work.difficulty];
  }
  return FIXED_EFFORT[work.kind];
}

/** Highest offered level at or below the target, else the lowest offered level above it. */
function clampTo(target: Effort, offered: readonly Effort[]): Effort {
  const targetRank = rank(target);
  const below = offered.filter((e) => rank(e) <= targetRank);
  if (below.length > 0) {
    return below.reduce((a, b) => (rank(b) > rank(a) ? b : a));
  }
  return offered.reduce((a, b) => (rank(b) < rank(a) ? b : a));
}

/** Effort for the work, adjusted by risk and model rule, then clamped to the model's offered efforts. */
export function decideEffort(input: {
  work: Work;
  modelRule: ModelRule;
  offered?: readonly Effort[] | undefined;
}): { effort: Effort; rule: EffortRule; clamped: boolean } {
  let effort = workEffort(input.work);
  let rule: EffortRule = "work";

  if (input.work.risky === true && rank(effort) < rank("high")) {
    effort = "high";
    rule = "risk-floor";
  }
  if (FALLBACK_RULES.has(input.modelRule) && rank(effort) < rank("xhigh")) {
    effort = "xhigh";
    rule = "fallback-move";
  }
  if (rank(effort) > rank("xhigh")) effort = "xhigh";

  let clamped = false;
  if (input.offered !== undefined && input.offered.length > 0 && !input.offered.includes(effort)) {
    effort = clampTo(effort, input.offered);
    rule = "clamp";
    clamped = true;
  }
  return { effort, rule, clamped };
}
