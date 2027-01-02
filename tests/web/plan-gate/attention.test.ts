import { describe, expect, test } from "bun:test";
import type { PlanIssue, PlanReason } from "@livespec/units";
import { attentionOf } from "../../../apps/web/src/lib/features/plan-gate/domain/attention.ts";
import { names, REQUIREMENT_ID, storedUnit } from "./plans.ts";

const issue = (code: PlanIssue["code"], message: string, subject?: string): PlanIssue => ({
  source: "units",
  code,
  message,
  ...(subject === undefined ? {} : { subject }),
});

const of = (issues: readonly PlanIssue[], reasons: readonly PlanReason[] = []) =>
  attentionOf({ issues, reasons, units: [storedUnit("store")], names });

const UNMET = "The plan cannot be approved as it is. Request changes to have it fixed.";
const RUNNING = "The checks on the base are still running. Try again when they have ended.";

describe("what needs attention on a plan", () => {
  test("Size limit can be accepted", () => {
    const shown = of([issue("too-many-units", "9 units exceed the limit of 8")]);

    expect(shown).toEqual({
      attention: [{ text: "9 units exceed the limit of 8. Approving accepts it.", blocks: false }],
    });
  });

  test("Plan changed for the worse", () => {
    const gap = 'requirement "Per-IP cap" scenario "Header missing" is not covered by any unit';

    expect(of([issue("coverage-gap", gap)])).toEqual({
      attention: [
        {
          text: 'requirement "Per-IP cap" scenario "Header missing" is not covered by any unit.',
          blocks: true,
        },
      ],
      blocked: UNMET,
    });
  });

  test("Reasons of an escalation", () => {
    const reasons: readonly PlanReason[] = [
      { code: "data", message: "store changes data", units: ["store"] },
      { code: "security", message: "api, web concerns security", units: ["api", "web"] },
      { code: "too-many-units", message: "9 units exceed the limit of 8", units: [] },
    ];

    expect(of([], reasons).attention).toEqual([
      { text: "store changes data. That is why the plan is shown to you.", blocks: false },
      { text: "api, web concerns security. That is why the plan is shown to you.", blocks: false },
    ]);
  });

  test("issues name their units and no internal id", () => {
    const { attention } = of([
      issue("green-on-base", "store already passes on the base", "u-store"),
      issue("invalid-unit", `0.covers.0: unknown requirement "${REQUIREMENT_ID}"`, "u-store"),
      issue("invalid-unit", '0.scenarios.0: requirement "doc-9" is not covered', "u-store"),
    ]);

    expect(attention.map(({ text }) => text)).toEqual([
      "store already passes on the base.",
      'store: unknown requirement "Per-IP cap".',
      "store: requirement is not covered.",
    ]);
  });

  test("only runs that are going ask to wait for them", () => {
    const pending = issue("base-run-pending", "base run of store is still running", "u-store");

    expect(of([pending])).toEqual({
      attention: [{ text: "base run of store is still running.", blocks: true }],
      blocked: RUNNING,
    });
    expect(of([pending, issue("no-units", "x")]).blocked).toBe(UNMET);
  });
});
