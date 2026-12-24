import { sameModel } from "@livespec/contracts";
import type { RuleCandidate } from "@livespec/decider";
import type { SessionRecord } from "../store/index.ts";
import type { Decided } from "./launch-decisions.ts";

/**
 * The launch the session's pin fixes without a decision, its effort not yet clamped to the model.
 * `undefined` when the session pins no model, or one that is not among `candidates`.
 */
export function pinnedDecision(
  r: SessionRecord,
  candidates: readonly RuleCandidate[],
): Decided | undefined {
  const model = r.pin?.model;
  if (r.pin === null || model === undefined) return undefined;
  if (!candidates.some((c) => sameModel(c.model, model))) return undefined;
  return { model, effort: r.pin.effort, decisionId: null };
}
