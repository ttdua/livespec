import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { decideReturn } from "../../src/domain/return.ts";
import { FLOW, closedMerged, facts, notStarted, startedAt, types } from "./testkit.ts";

type Input = Parameters<typeof decideReturn>[2];
const input = (over: Partial<Input> = {}): Input => ({
  phaseId: "define",
  reason: "spec was wrong",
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

  describe("at the cap", () => {
    const c = startedAt("build", {
      iterations: { define: 1, build: 1 },
      state: { leftPlan: true, changeIterations: 3 },
    });
    const newest = idOf("request", "stuck-2");
    const other = idOf("request", "stuck-1");
    type Outcome = ReturnType<typeof code>;
    type Answer = NonNullable<Input["latest"]>["answer"];
    const TABLE: readonly (readonly [Answer | "none", Outcome, Outcome | undefined, Outcome])[] = [
      ["none", "cap-reached", undefined, "stuck-not-allowing"],
      ["pending", "cap-reached", "stuck-not-allowing", "stuck-not-allowing"],
      ["allowing", "moved", "moved", "stuck-not-allowing"],
      ["not-allowing", "cap-reached", "stuck-not-allowing", "stuck-not-allowing"],
    ];
    for (const [answer, bare, own, foreign] of TABLE) {
      const latest = answer === "none" ? {} : { latest: { id: newest, answer } };
      const outcome = (named?: typeof newest) =>
        code(decideReturn(c, FLOW, input({ ...latest, ...(named && { named }) }), facts()));
      test(`newest request ${answer}`, () => {
        expect(outcome()).toBe(bare);
        if (own !== undefined) expect(outcome(newest)).toBe(own);
        expect(outcome(other)).toBe(foreign);
      });
    }

    test("the row and its event carry the iterations over every budget", () => {
      const r = decideReturn(c, FLOW, input({ spentEpisodes: 2 }), facts());
      if (!r.ok || r.value.kind !== "cap-reached") throw new Error("expected cap");
      expect(r.value.iterations).toBe(9);
      expect(r.value.steps).toMatchObject([{ kind: "stuck-raised", detail: "9" }]);
      expect(r.value.events).toMatchObject([
        { type: "change.step-recorded", payload: { step: "stuck-raised" } },
      ]);
    });

    for (const named of [undefined, newest]) {
      test(`a move by ${named === undefined ? "a call without the id" : "its id"} restarts the count and records the request`, () => {
        const latest = { id: newest, answer: "allowing" } as const;
        const m = moved(decideReturn(c, FLOW, input({ latest, ...(named && { named }) }), facts()));
        expect(m.change.state).toMatchObject({
          changeIterations: 1,
          phase: { phaseId: "define", iteration: 2 },
        });
        expect(m.steps).toMatchObject([{ kind: "phase-returned", detail: newest }]);
      });
    }
  });

  test("a named request is ignored within the cap and not recorded", () => {
    const c = startedAt("build", { state: { leftPlan: true, changeIterations: 1 } });
    const m = moved(decideReturn(c, FLOW, input({ named: idOf("request", "stuck-1") }), facts()));
    expect(m.change.state).toMatchObject({ changeIterations: 2 });
    expect(m.steps[0]?.detail).toBeUndefined();
  });

  test("cap comes from the flow", () => {
    const flow = { ...FLOW, changeIterations: 1 };
    const c = startedAt("build", { state: { leftPlan: true, changeIterations: 1 } });
    expect(code(decideReturn(c, flow, input(), facts()))).toBe("cap-reached");
  });
});
