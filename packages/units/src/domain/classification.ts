import type { BuildMode, CapabilityTag } from "@livespec/contracts";
import { inferTags } from "./tags.ts";
import type { PlannedUnit, Unit, UnitClassification } from "./unit.ts";

export type AdvisedBuildMode = {
  readonly buildMode: BuildMode;
  readonly source: "decider" | "rules";
};

/** Given tags first, then inferred tags not already given. */
export function mergeTags(
  given: readonly CapabilityTag[],
  files: readonly string[],
): readonly CapabilityTag[] {
  return [...new Set([...given, ...inferTags(files)])];
}

/**
 * Build mode precedence: given by the main agent, else a stored `user` choice,
 * else the advisor (falling back to inline by rules when it has no answer).
 */
export function classificationOf(
  planned: PlannedUnit,
  stored: Unit | undefined,
  advised: AdvisedBuildMode | undefined,
): UnitClassification {
  const tags = mergeTags(planned.tags ?? [], planned.files);
  if (planned.buildMode) {
    return {
      difficulty: planned.difficulty,
      tags,
      buildMode: planned.buildMode,
      buildModeBy: "main-agent",
    };
  }
  if (stored?.classification.buildModeBy === "user") {
    return {
      difficulty: planned.difficulty,
      tags,
      buildMode: stored.classification.buildMode,
      buildModeBy: "user",
    };
  }
  const answer = advised ?? { buildMode: "inline" as const, source: "rules" as const };
  return {
    difficulty: planned.difficulty,
    tags,
    buildMode: answer.buildMode,
    buildModeBy: answer.source,
  };
}

/** Units whose build mode the advisor must decide for this plan. */
export const needsAdvice = (planned: PlannedUnit, stored: Unit | undefined): boolean =>
  planned.buildMode === undefined && stored?.classification.buildModeBy !== "user";
