import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { coverageView } from "../../../apps/web/src/lib/features/plan-gate/domain/coverage-view.ts";
import { REQUIREMENT_ID, storedUnit } from "./plans.ts";

const row = (scenario: string, unitIds: readonly string[]) => ({
  requirementId: REQUIREMENT_ID,
  requirement: "Per-IP cap",
  scenario,
  unitIds: unitIds.map((id) => idOf("unit", id)),
});

describe("coverage of a plan gate", () => {
  test("Coverage gap is marked", () => {
    const rows = [row("Over cap", ["u-api"]), row("Header missing", [])];

    expect(coverageView(rows, [storedUnit("api")])).toEqual({
      coverage: [
        {
          requirement: "Per-IP cap",
          scenarios: [
            { name: "Over cap", units: ["api"] },
            { name: "Header missing", units: [] },
          ],
        },
      ],
      gaps: 1,
    });
  });

  test("Change without a delta", () => {
    expect(coverageView([], [storedUnit("api")])).toEqual({ coverage: [], gaps: 0 });
  });
});
