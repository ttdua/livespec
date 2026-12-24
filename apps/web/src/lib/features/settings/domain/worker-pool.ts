import {
  CAPABILITY_TAGS,
  err,
  ok,
  OPERATING_TRAITS,
  type ModelTier,
  type Result,
  type Scored,
} from "@livespec/contracts";
import type { ModelPatch, WorkerAgent, WorkerModel } from "@livespec/model-pools";
import type { FormIssue } from "./messages.ts";

export const WHOLE_NUMBER_MESSAGE = "Use a whole number of at least 1.";
export const SCORE_MESSAGE = "Use a number from 0 to 1.";
export const COMMAND_MESSAGE = "Enter a command.";

/** The runtime choice whose command and settings the user types, instead of a known runtime. */
export const CUSTOM_RUNTIME_KEY = "custom";

/** Every scored key; a score field of the model form is addressed by its index here. */
export const SCORED_TAGS: readonly Scored[] = [...CAPABILITY_TAGS, ...OPERATING_TRAITS];

export type UnusedReason =
  "runtime-off" | "check-failed" | "not-checked" | "not-offered" | "disabled" | "no-tier";

/**
 * Words why a model that the pool does not offer to sessions is not used: the first match in the
 * order of `UnusedReason`, or `null` when nothing on the runtime or the model speaks against it.
 */
export function notUsedReason(
  agent: Pick<WorkerAgent, "enabled" | "lastCheck">,
  model: Pick<WorkerModel, "available" | "enabled" | "tier">,
): UnusedReason | null {
  if (!agent.enabled) return "runtime-off";
  if (agent.lastCheck?.ok === false) return "check-failed";
  if (agent.lastCheck === undefined) return "not-checked";
  if (!model.available) return "not-offered";
  if (!model.enabled) return "disabled";
  return model.tier === undefined ? "no-tier" : null;
}

/** The values of a worker model that its edit form shows and submits. */
export type ModelValues = {
  readonly enabled: boolean;
  readonly tier: ModelTier | null;
  readonly sessionLimit: number | null;
  readonly breaksCache: boolean | null;
  readonly scores: Readonly<Partial<Record<Scored, number>>>;
};

/**
 * The patch holding only the values that differ between `shown`, as the form was opened, and
 * `submitted`; `null` clears a field. A score that had a value and was submitted empty is refused,
 * because a score cannot be cleared.
 */
export function modelPatchOf(
  shown: ModelValues,
  submitted: ModelValues,
): Result<ModelPatch, FormIssue[]> {
  const issues: FormIssue[] = [];
  const scores: Partial<Record<Scored, number>> = {};
  for (const [index, tag] of SCORED_TAGS.entries()) {
    const value = submitted.scores[tag];
    if (value === shown.scores[tag]) continue;
    if (value === undefined) {
      issues.push({ path: ["scores", String(index), "value"], message: SCORE_MESSAGE });
    } else {
      scores[tag] = value;
    }
  }
  if (issues.length > 0) return err(issues);
  const { enabled, tier, sessionLimit, breaksCache } = submitted;
  return ok({
    ...(enabled === shown.enabled ? {} : { enabled }),
    ...(tier === shown.tier ? {} : { tier }),
    ...(sessionLimit === shown.sessionLimit ? {} : { sessionLimit }),
    ...(breaksCache === shown.breaksCache ? {} : { breaksCache }),
    ...(Object.keys(scores).length === 0 ? {} : { scores }),
  });
}
