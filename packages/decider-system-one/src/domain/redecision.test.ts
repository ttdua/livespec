import { expect, test } from "bun:test";
import { EFFORT_TRIGGER_KINDS } from "./triggers.ts";
import { decideRedecision, type RedecisionInput } from "./redecision.ts";

const base: RedecisionInput = {
  sessionKind: "main",
  breaksCache: false,
  triggers: [{ kind: "phase", id: "m1", text: "" }],
  current: "high",
  highest: "max",
};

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
  });
  expect(decideRedecision({ ...base, fixRound: 5, breaksCache: true })).toEqual({
    action: "fixed",
    level: "max",
  });
});

test("fix round 5 gives the highest level", () => {
  expect(decideRedecision({ ...base, fixRound: 5 })).toEqual({ action: "fixed", level: "max" });
  expect(decideRedecision({ ...base, fixRound: 5, highest: "xhigh" })).toEqual({
    action: "fixed",
    level: "xhigh",
  });
});

test("other fix rounds follow the normal policy", () => {
  expect(decideRedecision({ ...base, fixRound: 4 })).toEqual({ action: "ask" });
});
