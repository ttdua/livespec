import { describe, expect, test } from "bun:test";
import { workFactsOf } from "../../src/rules/facts.ts";

describe("workFactsOf", () => {
  test("implementer facts cap the files", () => {
    const files = Array.from({ length: 80 }, (_, i) => `f${i}.ts`);
    expect(
      workFactsOf({
        kind: "implementer",
        difficulty: "high",
        tags: [],
        files,
        fixRound: 2,
        risky: true,
      }),
    ).toEqual({ difficulty: "high", files: files.slice(0, 50), fixRound: 2, risky: true });
  });

  test("reviewer persona", () => {
    expect(workFactsOf({ kind: "reviewer", persona: "security" })).toEqual({
      persona: "security",
    });
  });

  test.each([0, 1, 3])("fix round %i", (fixRound) => {
    const facts = workFactsOf({
      kind: "implementer",
      difficulty: "low",
      tags: [],
      files: [],
      fixRound,
    });
    expect(facts.fixRound).toBe(fixRound);
  });

  test("main work with priority only", () => {
    expect(workFactsOf({ kind: "main", phase: "plan", areas: [], ui: false }, "urgent")).toEqual({
      priority: "urgent",
    });
  });

  test("other kinds carry risky only", () => {
    expect(workFactsOf({ kind: "scout", risky: true })).toEqual({ risky: true });
    expect(workFactsOf({ kind: "shaping" })).toEqual({});
    expect(workFactsOf({ kind: "verifier", risky: false })).toEqual({ risky: false });
  });
});
