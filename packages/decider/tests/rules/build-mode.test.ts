import { describe, expect, test } from "bun:test";
import type { BuildMode } from "@livespec/contracts";
import {
  type BuildModeInput,
  type BuildModeRule,
  decideBuildMode,
} from "../../src/rules/build-mode.ts";

const base: BuildModeInput = {
  setting: "auto",
  unitCount: 2,
  difficulty: "low",
  mainContextUsage: 0.3,
  mainFit: 0.8,
  fixRound: 1,
};

type Case = [string, Partial<BuildModeInput>, { buildMode: BuildMode; rule: BuildModeRule }];

describe("Build mode table", () => {
  test.each<Case>([
    ["auto, all clear", {}, { buildMode: "inline", rule: "inline" }],
    ["auto, 3 units", { unitCount: 3 }, { buildMode: "subagent", rule: "unit-count" }],
    [
      "auto, medium difficulty",
      { difficulty: "medium" },
      { buildMode: "subagent", rule: "difficulty" },
    ],
    ["auto, context at 0.6", { mainContextUsage: 0.6 }, { buildMode: "subagent", rule: "context" }],
    ["auto, main fit 0.5", { mainFit: 0.5 }, { buildMode: "subagent", rule: "main-fit" }],
    ["auto, fix round 2", { fixRound: 2 }, { buildMode: "subagent", rule: "retry" }],
    [
      "inline setting",
      { setting: "inline", unitCount: 5, difficulty: "high", mainContextUsage: 0.9, mainFit: 0.2 },
      { buildMode: "inline", rule: "change-setting" },
    ],
    [
      "unit override beats setting",
      {
        setting: "subagent",
        unitOverride: "inline",
        unitCount: 5,
        difficulty: "high",
        mainContextUsage: 0.9,
        mainFit: 0.2,
      },
      { buildMode: "inline", rule: "unit-override" },
    ],
  ])("%s", (_name, overrides, expected) => {
    expect(decideBuildMode({ ...base, ...overrides })).toEqual(expected);
  });
});
