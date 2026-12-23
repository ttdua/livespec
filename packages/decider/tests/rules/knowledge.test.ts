import { describe, expect, test } from "bun:test";
import type { Difficulty } from "@livespec/contracts";
import { knowledgeScore } from "../../src/rules/knowledge.ts";
import type { ImplementerWork } from "../../src/rules/work.ts";

const unit = (difficulty: Difficulty, extra: Partial<ImplementerWork> = {}): ImplementerWork => ({
  kind: "implementer",
  difficulty,
  tags: [],
  files: [],
  fixRound: 0,
  ...extra,
});

describe("knowledgeScore", () => {
  test("scores by work", () => {
    expect(knowledgeScore({ kind: "scout" })).toBe(0.5);
    expect(knowledgeScore(unit("low"))).toBe(0.8);
    expect(knowledgeScore(unit("medium"))).toBe(1.3);
    expect(knowledgeScore({ kind: "reviewer" })).toBe(1.3);
    expect(knowledgeScore(unit("high"))).toBe(1.8);
    expect(knowledgeScore({ kind: "main", phase: "build", areas: [], ui: false })).toBe(1.8);
    expect(knowledgeScore({ kind: "verifier" })).toBe(0.5);
    expect(knowledgeScore({ kind: "shaping" })).toBe(1.8);
  });

  test("specialist depth", () => {
    expect(knowledgeScore(unit("high", { tags: ["data"] }))).toBe(2.0);
  });

  test("security reviewer depth", () => {
    expect(knowledgeScore({ kind: "reviewer", persona: "security" })).toBe(1.5);
  });

  test("risk and retries do not move the score", () => {
    expect(knowledgeScore(unit("medium", { risky: true, fixRound: 2 }))).toBe(1.3);
  });
});
