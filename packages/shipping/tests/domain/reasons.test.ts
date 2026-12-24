import { describe, expect, test } from "bun:test";
import type { CheckRun } from "@livespec/contracts";
import { reasonsOf } from "../../src/domain/reasons.ts";
import type { ShippedPull, Shipment } from "../../src/domain/shipment.ts";
import { problemOf, pullOf, shipmentIn } from "../testing/builders.ts";

const PUSHED = pullOf().pushedAt.getTime();
const inShip = (s: Shipment, afterMs = 0) => reasonsOf(s, "ship", new Date(PUSHED + afterMs));
const open = (patch: Partial<ShippedPull>): Shipment => ({
  ...shipmentIn.open(),
  stage: "open",
  pull: pullOf(patch),
});
const check = (state: CheckRun["state"]): CheckRun[] => [{ name: "ci-ok", state, required: true }];
const waits = (detail: string) => ({ code: "external-wait", detail }) as const;
const problem = (detail: string) => ({ code: "system-problem", detail }) as const;

describe("shipping status reasons", () => {
  test("CI running", () => {
    expect(inShip(open({ checks: check("pending") }))).toEqual([waits("CI running on PR #7")]);
  });

  test("Ready and failed checks", () => {
    expect(inShip(open({ checks: check("success") }))).toEqual([waits("PR #7 ready to merge")]);
    expect(inShip(open({ checks: check("failure") }))).toEqual([waits("Checks failed on PR #7")]);
  });

  test("Pull request without checks", () => {
    expect(inShip(open({}), 119_999)).toEqual([waits("CI running on PR #7")]);
    expect(inShip(open({}), 300_000)).toEqual([waits("PR #7 has no checks")]);
  });

  test.each([
    ["publishing", "Opening the pull request"],
    ["merging", "Merging PR #7"],
    ["landing", "Recording the merge of PR #7"],
  ] as const)("a %s shipment waits", (stage, detail) => {
    expect(inShip(shipmentIn[stage]())).toEqual([waits(detail)]);
  });

  test("Problem shown", () => {
    const message = "the main clone could not be fast-forwarded (dirty)";
    const s = { ...shipmentIn.landing(), problem: problemOf({ step: "main-clone", message }) };
    expect(inShip(s)).toEqual([waits("Recording the merge of PR #7"), problem(message)]);
  });

  test("a pull request closed on the forge is a problem, and no check state is shown", () => {
    expect(inShip(open({ state: "closed", checks: check("success") }))).toEqual([
      waits("PR #7 needs a new Ship gate"),
      problem("PR #7 was closed on the forge"),
    ]);
  });

  test("a failed publish over a closed pull request shows the problem of the step", () => {
    const s: Shipment = {
      ...shipmentIn.publishing(),
      stage: "publishing",
      pull: pullOf({ state: "closed" }),
      problem: problemOf(),
    };
    expect(inShip(s)).toEqual([waits("Opening the pull request"), problem(problemOf().message)]);
  });

  test.each(["specify", "build", undefined] as const)("Returned change (%s)", (kind) => {
    const now = new Date(PUSHED);
    expect(reasonsOf(shipmentIn.open(), kind, now)).toEqual([]);
    expect(reasonsOf({ ...shipmentIn.publishing(), problem: problemOf() }, kind, now)).toEqual([]);
    expect(reasonsOf(open({ state: "closed" }), kind, now)).toEqual([]);
    expect(reasonsOf(shipmentIn.unrecorded(), kind, now)).toEqual([problem(problemOf().message)]);
  });

  test("an unrecorded shipment gives only its problem in ship", () => {
    expect(inShip(shipmentIn.unrecorded())).toEqual([problem(problemOf().message)]);
  });

  test.each(["merged", "abandoned"] as const)("a %s shipment gives none", (stage) => {
    expect(inShip(shipmentIn[stage]())).toEqual([]);
  });
});
