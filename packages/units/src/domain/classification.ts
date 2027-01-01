import type { BuildMode, CapabilityTag } from "@livespec/contracts";
import { inferTags } from "./tags.ts";
import type { PlannedUnit, Unit, UnitClassification } from "./unit.ts";
import { sameTags } from "./versions.ts";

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

/** The build mode the port decided for a stored unit; none when somebody chose it. */
function storedAdvice(stored: Unit | undefined): AdvisedBuildMode | undefined {
  if (!stored) return undefined;
  const { buildMode, buildModeBy } = stored.classification;
  return buildModeBy === "decider" || buildModeBy === "rules"
    ? { buildMode, source: buildModeBy }
    : undefined;
}

/**
 * Build mode precedence: given by the main agent, else a stored `user` choice,
 * else the advisor, else what it decided before (inline by rules without either).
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
  const answer = advised ??
    storedAdvice(stored) ?? { buildMode: "inline" as const, source: "rules" as const };
  return {
    difficulty: planned.difficulty,
    tags,
    buildMode: answer.buildMode,
    buildModeBy: answer.source,
  };
}

/** What `needsAdvice` compares a planned unit with. */
export type AdviceContext = {
  /** Digest of the planned contract. */
  readonly digest: string;
  readonly unitCount: number;
  /** Units not dropped in the stored plan. */
  readonly storedCount: number;
};

/**
 * Whether the advisor must decide the unit's build mode: not when one is given or the user chose
 * it, nor when the port decided it before for the same contract, difficulty, tags and number of
 * units.
 */
export function needsAdvice(
  planned: PlannedUnit,
  stored: Unit | undefined,
  same: AdviceContext,
): boolean {
  if (planned.buildMode !== undefined) return false;
  if (stored?.classification.buildModeBy === "user") return false;
  if (!stored || stored.dropped || storedAdvice(stored) === undefined) return true;
  return !(
    stored.digest === same.digest &&
    same.unitCount === same.storedCount &&
    stored.classification.difficulty === planned.difficulty &&
    sameTags(stored.classification.tags, mergeTags(planned.tags ?? [], planned.files))
  );
}
