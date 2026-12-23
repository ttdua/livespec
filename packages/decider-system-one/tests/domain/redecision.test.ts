import { expect, test } from "bun:test";
import { EFFORT_TRIGGER_KINDS } from "../../src/domain/triggers.ts";
import { decideRedecision, type RedecisionInput } from "../../src/domain/redecision.ts";

const base: RedecisionInput = {
  sessionKind: "main",
  breaksCache: false,
  triggers: [{ kind: "phase", id: "m1", text: "" }],
  current: "high",
  highest: "max",
  offered: ["low", "medium", "high", "xhigh"],
};

const FIX5 = "fix round 5 uses the highest supported level";

test("main and shaping ask on each trigger kind", () => {
  for (const sessionKind of ["main", "shaping"] as const) {
    for (const kind of EFFORT_TRIGGER_KINDS) {
      expect(
        decideRedecision({ ...base, sessionKind, triggers: [{ kind, id: "x", text: "" }] }),
      ).toEqual({ action: "ask" });
    }
  }
});

test("empty batch keeps", () => {
  expect(decideRedecision({ ...base, triggers: [] })).toEqual({
    action: "keep",
    reason: "no trigger",
  });
});

test("subagent keeps", () => {
  expect(decideRedecision({ ...base, sessionKind: "subagent" }).action).toBe("keep");
});

test("flagged model keeps", () => {
  expect(decideRedecision({ ...base, breaksCache: true }).action).toBe("keep");
});

test("fix round 5 wins over a subagent session and a flagged model", () => {
  expect(decideRedecision({ ...base, fixRound: 5, sessionKind: "subagent" })).toEqual({
    action: "fixed",
    level: "max",
    reason: FIX5,
  });
  expect(decideRedecision({ ...base, fixRound: 5, breaksCache: true })).toEqual({
    action: "fixed",
    level: "max",
    reason: FIX5,
  });
});

test("fix round 5 gives the highest level", () => {
  expect(decideRedecision({ ...base, fixRound: 5 })).toEqual({
    action: "fixed",
    level: "max",
    reason: FIX5,
  });
  expect(decideRedecision({ ...base, fixRound: 5, highest: "xhigh" })).toEqual({
    action: "fixed",
    level: "xhigh",
    reason: FIX5,
  });
});

test("other fix rounds follow the normal policy", () => {
  expect(decideRedecision({ ...base, fixRound: 4 })).toEqual({ action: "ask" });
});

test("no offerable effort keeps", () => {
  expect(decideRedecision({ ...base, offered: [] })).toEqual({
    action: "keep",
    reason: "no offerable effort",
  });
});

test("one offerable effort is fixed with its reason", () => {
  expect(decideRedecision({ ...base, offered: ["high"] })).toEqual({
    action: "fixed",
    level: "high",
    reason: "single offered level",
  });
});

test("fix round 5 wins over a single offered level", () => {
  expect(decideRedecision({ ...base, offered: ["high"], fixRound: 5 })).toMatchObject({
    action: "fixed",
    level: "max",
    reason: FIX5,
  });
});

test("eligibility keeps win over a single offered level", () => {
  expect(decideRedecision({ ...base, offered: ["high"], sessionKind: "subagent" }).action).toBe(
    "keep",
  );
  expect(decideRedecision({ ...base, offered: ["high"], triggers: [] }).action).toBe("keep");
});
