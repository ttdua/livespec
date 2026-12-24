import { describe, expect, test } from "bun:test";
import { idOf, ok } from "@livespec/contracts";
import { decision } from "../../src/domain/decision.ts";
import type { UnitRequestOpener } from "../../src/server/ports.ts";
import { withStuckRequest } from "../../src/server/with-stuck-request.ts";
import { planOf, unitOf } from "../testing/builders.ts";

const REQUEST = idOf("request", "r1");

const opener: UnitRequestOpener = {
  openAmendment: async () => ok(REQUEST),
  raiseStuck: async () => REQUEST,
  withdrawStuck: async () => {},
};

describe("withStuckRequest", () => {
  test("keeps the decision's change of the stuck unit and adds the request id", async () => {
    const loaded = unitOf("form");
    const changed = { ...loaded, budgetFrom: 3 };
    const stuck = { unitId: loaded.id, rounds: 5 };

    const result = await withStuckRequest(
      opener,
      [loaded],
      decision({ plan: planOf(), units: [changed], stuck }),
    );

    expect(result.units).toEqual([{ ...changed, stuckRequestId: REQUEST }]);
  });
});
