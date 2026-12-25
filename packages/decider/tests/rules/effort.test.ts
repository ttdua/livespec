import { describe, expect, test } from "bun:test";
import { type Effort, EFFORTS, type PhaseKind } from "@livespec/contracts";
import type { ModelRule } from "../../src/rules/candidate.ts";
import { decideEffort, workEffort } from "../../src/rules/effort.ts";
import type { Work } from "../../src/rules/work.ts";

const scout: Work = { kind: "scout" };
const shaping: Work = { kind: "shaping" };
const reviewer: Work = { kind: "reviewer" };
const verifier: Work = { kind: "verifier" };
const main = (phase: PhaseKind): Work => ({ kind: "main", phase, areas: [], ui: false });
const implementer = (difficulty: "low" | "medium" | "high", fixRound = 1): Work => ({
  kind: "implementer",
  difficulty,
  tags: [],
  files: [],
  fixRound,
});

const ALL_WORK: readonly Work[] = [
  scout,
  shaping,
  reviewer,
  verifier,
  main("specify"),
  main("plan"),
  main("build"),
  main("review"),
  main("ship"),
  implementer("low"),
  implementer("medium"),
  implementer("high"),
  implementer("high", 2),
  implementer("low", 4),
];

describe("effort by rules", () => {
  test("scout works with care", () => {
    expect(decideEffort({ work: scout, modelRule: "frontier" })).toEqual({
      effort: "high",
      rule: "work",
      clamped: false,
    });
  });

  test.each<[string, Work, Effort]>([
    ["implementer low unit", implementer("low"), "medium"],
    ["implementer medium unit", implementer("medium"), "high"],
    ["implementer high unit", implementer("high"), "xhigh"],
    ["main plan", main("plan"), "xhigh"],
    ["main specify", main("specify"), "xhigh"],
    ["main ship", main("ship"), "high"],
    ["main build", main("build"), "high"],
    ["main review", main("review"), "high"],
    ["shaping", shaping, "xhigh"],
    ["reviewer", reviewer, "high"],
    ["verifier", verifier, "high"],
    ["implementer fix round 2", implementer("low", 2), "xhigh"],
  ])("Efforts by work: %s", (_name, work, expected) => {
    expect(workEffort(work)).toBe(expected);
  });

  test("First build is not a retry", () => {
    expect(workEffort(implementer("medium", 1))).toBe("high");
    expect(workEffort(implementer("medium", 2))).toBe("xhigh");
  });

  test("risk floor", () => {
    const work: Work = { ...implementer("low"), risky: true };
    expect(decideEffort({ work, modelRule: "frontier" })).toEqual({
      effort: "high",
      rule: "risk-floor",
      clamped: false,
    });
  });

  test("risk floor that changes nothing", () => {
    const work: Work = { ...implementer("high"), risky: true };
    expect(decideEffort({ work, modelRule: "frontier" })).toEqual({
      effort: "xhigh",
      rule: "work",
      clamped: false,
    });
  });

  test.each<ModelRule>(["tier-down", "below-threshold"])(
    "fallback move raises effort: %s",
    (modelRule) => {
      expect(decideEffort({ work: implementer("medium"), modelRule })).toEqual({
        effort: "xhigh",
        rule: "fallback-move",
        clamped: false,
      });
    },
  );

  test("move up keeps the effort", () => {
    expect(decideEffort({ work: implementer("low"), modelRule: "tier-up" })).toEqual({
      effort: "medium",
      rule: "work",
      clamped: false,
    });
  });

  test("clamp to the model", () => {
    expect(
      decideEffort({
        work: implementer("high"),
        modelRule: "frontier",
        offered: ["low", "medium", "high"],
      }),
    ).toEqual({ effort: "high", rule: "clamp", clamped: true });
  });

  test("clamp up when nothing lower is offered", () => {
    expect(
      decideEffort({
        work: implementer("medium"),
        modelRule: "frontier",
        offered: ["xhigh", "max"],
      }),
    ).toEqual({ effort: "xhigh", rule: "clamp", clamped: true });
  });

  test("never max outside fix round 5", () => {
    for (const work of ALL_WORK) {
      const { effort } = decideEffort({ work, modelRule: "tier-down", offered: EFFORTS });
      expect(effort).not.toBe("max");
      expect(effort).not.toBe("low");
    }
  });

  test.each<[string, readonly Effort[] | undefined]>([
    ["empty offered", []],
    ["absent offered", undefined],
  ])("%s leaves effort unchanged", (_name, offered) => {
    expect(decideEffort({ work: implementer("medium"), modelRule: "frontier", offered })).toEqual({
      effort: "high",
      rule: "work",
      clamped: false,
    });
  });
});
