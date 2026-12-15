import { MODE_TARGETS } from "@livespec/decider";
import {
  offeredTiersFor,
  type EffortDecisionRequest,
  type SessionDecisionRequest,
} from "@livespec/contracts";
import { encodeDeciderContext } from "../domain/context.ts";
import { offerableEfforts } from "../domain/offered.ts";
import type { DecisionContext } from "./types.ts";

/** The decider-facing context string: target mix of the mode and the risk signals. */
export function contextString(ctx: DecisionContext, withTriggers = false): string {
  return encodeDeciderContext({
    targetMix: MODE_TARGETS[ctx.mode],
    riskSignals: ctx.riskSignals,
    reviewerIndependence: ctx.reviewerIndependence ?? false,
    triggers: withTriggers ? ctx.triggers.map((t) => ({ kind: t.kind, text: t.text })) : [],
  });
}

/** Candidates pass through unchanged; efforts are the offerable ones the model supports. */
export function sessionRequestFor(
  req: SessionDecisionRequest,
  ctx: DecisionContext,
): SessionDecisionRequest {
  return {
    ...req,
    offeredEfforts: offerableEfforts(ctx.supportedEfforts),
    offeredTiers: offeredTiersFor(req.frontierAllowed),
    context: contextString(ctx),
  };
}

export function effortRequestFor(
  req: EffortDecisionRequest,
  ctx: DecisionContext,
): EffortDecisionRequest {
  return {
    ...req,
    offeredEfforts: offerableEfforts(ctx.supportedEfforts),
    context: contextString(ctx, true),
  };
}
