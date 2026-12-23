import { describe, expect, test } from "bun:test";
import { stopFor } from "../../src/domain/stops.ts";
import { AT, buildOf, loopChange, loopUnit } from "../testing/builders.ts";

const later = new Date(AT.getTime() + 1);
const facts = { build: buildOf(), change: loopChange(), unit: loopUnit() };

describe("stopFor", () => {
  test.each([
    ["the change is gone", { change: undefined }, "change-closed"],
    ["the change is closed", { change: loopChange({ stage: "closed" }) }, "change-closed"],
    [
      "interrupted after the dispatch",
      { change: loopChange({ lastInterruptAt: later }) },
      "interrupted",
    ],
    [
      "another phase",
      { change: loopChange({ phase: { id: "define", kind: "specify", iteration: 2 } }) },
      "phase-left",
    ],
    ["the unit is gone", { unit: undefined }, "unit-changed"],
    ["the unit is dropped", { unit: loopUnit({ dropped: true }) }, "unit-changed"],
    ["another contract", { unit: loopUnit({ digest: "d2" }) }, "unit-changed"],
  ] as const)("%s", (_name, patch, expected) => {
    expect(stopFor({ ...facts, ...patch })).toBe(expected);
  });

  test("nothing holds for a running change", () => {
    expect(stopFor(facts)).toBeUndefined();
  });
  test("a paused change stops nothing", () => {
    expect(stopFor({ ...facts, change: loopChange({ paused: true }) })).toBeUndefined();
  });
  test("an interrupt before the dispatch stops nothing", () => {
    expect(stopFor({ ...facts, change: loopChange({ lastInterruptAt: AT }) })).toBeUndefined();
  });
});
