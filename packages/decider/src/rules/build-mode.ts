import type { BuildMode, Difficulty } from "@livespec/contracts";
import { FIT_THRESHOLD } from "./fit.ts";
import { RETRY_FROM_ROUND } from "./work.ts";

export const BUILD_MODE_SETTINGS = ["auto", "inline", "subagent"] as const;
export type BuildModeSetting = (typeof BUILD_MODE_SETTINGS)[number];

export type BuildModeRule =
  | "unit-override"
  | "change-setting"
  | "retry"
  | "unit-count"
  | "difficulty"
  | "context"
  | "main-fit"
  | "inline";

export type BuildModeInput = {
  setting: BuildModeSetting;
  unitOverride?: BuildMode;
  unitCount: number;
  difficulty: Difficulty;
  mainContextUsage: number;
  mainFit: number;
  fixRound: number;
};

/** First matching rule wins (design D10). */
export function decideBuildMode(input: BuildModeInput): {
  buildMode: BuildMode;
  rule: BuildModeRule;
} {
  if (input.unitOverride !== undefined) {
    return { buildMode: input.unitOverride, rule: "unit-override" };
  }
  if (input.setting !== "auto") {
    return { buildMode: input.setting, rule: "change-setting" };
  }
  if (input.fixRound >= RETRY_FROM_ROUND) return { buildMode: "subagent", rule: "retry" };
  if (input.unitCount >= 3) return { buildMode: "subagent", rule: "unit-count" };
  if (input.difficulty !== "low") return { buildMode: "subagent", rule: "difficulty" };
  if (input.mainContextUsage >= 0.6) return { buildMode: "subagent", rule: "context" };
  if (input.mainFit < FIT_THRESHOLD) return { buildMode: "subagent", rule: "main-fit" };
  return { buildMode: "inline", rule: "inline" };
}
