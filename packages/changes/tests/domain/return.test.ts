import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { decideReturn } from "../../src/domain/return.ts";
import { FLOW, closedMerged, facts, notStarted, startedAt, types } from "./testkit.ts";

type Input = Parameters<typeof decideReturn>[2];
const input = (over: Partial<Input> = {}): Input => ({
  phaseId: "define",
  reason: "spec was wrong",
  stuckAlreadyRaised: false,
  ...over,
});
const code = (r: ReturnType<typeof decideReturn>) => (r.ok ? r.value.kind : r.error.code);
function moved(r: ReturnType<typeof decideReturn>) {
  if (!r.ok || r.value.kind !== "moved") throw new Error("expected move");
  return r.value;
}
const iters = { define: 1, plan: 1, build: 1, review: 1 };

describe("decideReturn", () => {
  test("back to an earlier phase at the next iteration", () => {
    const m = moved(
      decideReturn(
        startedAt("review", { iterations: iters }),
        FLOW,
        input({ phaseId: "plan", reason: "U3 needs a new unit" }),
        facts(),
      ),
    );
    expect(m.change.state).toMatchObject({
      phase: { phaseId: "plan", iteration: 2 },
      phaseIterations: { plan: 2 },
    });
    expect(m.steps).toEqual([
      expect.objectContaining({
        kind: "phase-returned",
        phaseId: "plan",
        iteration: 2,
        reason: "U3 needs a new unit",
      }),
    ]);
    expect(types(m.events)).toEqual(["change.phase-returned", "change.phase-entered"]);
  });

  test("refusals", () => {
    const c = startedAt("plan");
    expect(code(decideReturn(c, FLOW, input({ phaseId: "plan" }), facts()))).toBe(
      "invalid-return-target",
    );
    expect(code(decideReturn(c, FLOW, input({ phaseId: "ship" }), facts()))).toBe(
      "invalid-return-target",
    );
    expect(code(decideReturn(c, FLOW, input({ phaseId: "nope" }), facts()))).toBe(
      "invalid-return-target",
    );
    expect(code(decideReturn(c, FLOW, input({ reason: "  " }), facts()))).toBe("invalid-change");
    expect(code(decideReturn(notStarted(), FLOW, input(), facts()))).toBe("not-started");
    expect(code(decideReturn(closedMerged(), FLOW, input(), facts()))).toBe("change-closed");
    expect(
      code(decideReturn(startedAt("plan", { state: { paused: true } }), FLOW, input(), facts())),
    ).toBe("change-paused");
  });

  test("counts only returns to specify after plan was left", () => {
    const before = moved(decideReturn(startedAt("plan"), FLOW, input(), facts()));
    expect(before.change.state).toMatchObject({ changeIterations: 0 });
    const after = moved(
      decideReturn(startedAt("build", { state: { leftPlan: true } }), FLOW, input(), facts()),
    );
    expect(after.change.state).toMatchObject({ changeIterations: 1, leftPlan: false });
    const toPlan = moved(
      decideReturn(
        startedAt("review", { state: { leftPlan: true } }),
        FLOW,
        input({ phaseId: "plan" }),
        facts(),
      ),
    );
    expect(toPlan.change.state).toMatchObject({ changeIterations: 0, leftPlan: false });
  });

  test("returning to the plan phase or before resets leftPlan; later targets keep it", () => {
    const toBuild = moved(
      decideReturn(
        startedAt("review", { state: { leftPlan: true } }),
        FLOW,
        input({ phaseId: "build" }),
        facts(),
      ),
    );
    expect(toBuild.change.state).toMatchObject({ leftPlan: true });
  });

  test("cap reached raises stuck once", () => {
    const c = startedAt("build", { state: { leftPlan: true, changeIterations: 3 } });
    const first = decideReturn(c, FLOW, input(), facts());
    if (!first.ok || first.value.kind !== "cap-reached") throw new Error("expected cap");
    expect(first.value.iterations).toBe(3);
    expect(first.value.steps.map((s) => s.kind)).toEqual(["stuck-raised"]);
    expect(first.value.events[0]).toMatchObject({
      type: "change.step-recorded",
      payload: { step: "stuck-raised" },
    });
    const again = decideReturn(c, FLOW, input({ stuckAlreadyRaised: true }), facts());
    if (!again.ok || again.value.kind !== "cap-reached") throw new Error("expected cap");
    expect(again.value.steps).toEqual([]);
    expect(again.value.events).toEqual([]);
  });

  test("an allowing answer moves and restarts the count at 1", () => {
    const c = startedAt("build", {
      iterations: { define: 1, build: 1 },
      state: { leftPlan: true, changeIterations: 3 },
    });
    const m = moved(
      decideReturn(c, FLOW, input({ stuck: "allowing", stuckAlreadyRaised: true }), facts()),
    );
    expect(m.change.state).toMatchObject({
      changeIterations: 1,
      phase: { phaseId: "define", iteration: 2 },
    });
  });

  test("an allowing move records the request it used on its row", () => {
    const c = startedAt("build", { state: { leftPlan: true, changeIterations: 3 } });
    const stuckRequestId = idOf("request", "stuck-1");
    const m = moved(
      decideReturn(
        c,
        FLOW,
        input({ stuck: "allowing", stuckRequestId, stuckAlreadyRaised: true }),
        facts(),
      ),
    );
    expect(m.steps[0]).toMatchObject({ kind: "phase-returned", detail: stuckRequestId });
  });

  test("a move within the cap records no request", () => {
    const c = startedAt("build", { state: { leftPlan: true, changeIterations: 1 } });
    const stuckRequestId = idOf("request", "stuck-1");
    const m = moved(decideReturn(c, FLOW, input({ stuck: "allowing", stuckRequestId }), facts()));
    expect(m.steps[0]?.detail).toBeUndefined();
  });

  test("pending or not-allowing does not move", () => {
    const c = startedAt("build", { state: { leftPlan: true, changeIterations: 3 } });
    expect(
      code(decideReturn(c, FLOW, input({ stuck: "pending", stuckAlreadyRaised: true }), facts())),
    ).toBe("stuck-not-allowing");
    expect(
      code(
        decideReturn(c, FLOW, input({ stuck: "not-allowing", stuckAlreadyRaised: true }), facts()),
      ),
    ).toBe("stuck-not-allowing");
  });

  test("stuck is ignored within the cap", () => {
    const m = moved(
      decideReturn(
        startedAt("build", { state: { leftPlan: true, changeIterations: 1 } }),
        FLOW,
        input({ stuck: "not-allowing" }),
        facts(),
      ),
    );
    expect(m.change.state).toMatchObject({ changeIterations: 2 });
  });

  test("cap comes from the flow", () => {
    const flow = { ...FLOW, changeIterations: 1 };
    const c = startedAt("build", { state: { leftPlan: true, changeIterations: 1 } });
    expect(code(decideReturn(c, flow, input(), facts()))).toBe("cap-reached");
  });
});
