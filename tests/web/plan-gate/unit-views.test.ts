import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { unitViews } from "../../../apps/web/src/lib/features/plan-gate/domain/unit-views.ts";
import { names, REQUIREMENT_ID, storedUnit } from "./plans.ts";

const finished = (outcome: "red" | "green" | "cannot-run", reason?: string) => ({
  state: "finished" as const,
  result: { outcome, outputTail: `${outcome} tail`, ...(reason === undefined ? {} : { reason }) },
});

describe("units of a plan gate", () => {
  test("Run that did not end red", () => {
    const runs = [
      finished("red"),
      finished("green"),
      finished("cannot-run", "timeout"),
      { state: "running" as const, runId: idOf("verify-run", "v1") },
      { state: "missing" as const },
    ];
    const units = runs.map((baseRun, position) =>
      storedUnit(`u${position}`, { baseRun, position }),
    );

    expect(unitViews(units, names).map(({ run }) => run)).toEqual([
      { state: "red", output: "red tail" },
      { state: "green", output: "green tail" },
      { state: "cannot-run", reason: "timeout", output: "cannot-run tail" },
      { state: "running", output: "" },
      { state: "missing", output: "" },
    ]);
  });

  test("Plan is read in the gate: names of requirements and scenarios, never ids", () => {
    const gone = idOf("doc", "req-gone");
    const form = storedUnit("form", {
      contract: { covers: [REQUIREMENT_ID, gone], files: ["web/Form.svelte"], depends: ["api"] },
    });

    const [view] = unitViews([form], names);

    expect(view).toMatchObject({
      name: "form",
      target: "unit/u-form",
      covers: 1,
      after: ["api"],
      files: ["web/Form.svelte"],
      verify: "bun test form",
      covered: [
        { requirement: "Per-IP cap", scenarios: ["Over cap"] },
        { requirement: "Unknown requirement", scenarios: [] },
      ],
      inferred: ["frontend"],
      difficulty: "low",
      buildMode: "subagent",
      proposedBy: "main-agent",
    });
  });

  test("dropped units are left out and the others are in plan order", () => {
    const units = [
      storedUnit("b", { position: 1 }),
      storedUnit("gone", { position: 2, dropped: true }),
      storedUnit("a", { position: 0 }),
    ];

    expect(unitViews(units, names).map(({ name }) => name)).toEqual(["a", "b"]);
  });
});
