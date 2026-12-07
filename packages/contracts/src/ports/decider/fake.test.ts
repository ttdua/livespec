import { describe, expect, test } from "bun:test";
import { idOf } from "../../kernel/ids.ts";
import { describeDeciderContract, type DeciderSubject } from "../../testing/decider.ts";
import { ScriptedDecider } from "./fake.ts";
import type { EffortDecisionRequest } from "./port.ts";

function subject(): DeciderSubject {
  const decider = new ScriptedDecider();
  return { decider, backend: decider };
}

describeDeciderContract("ScriptedDecider", subject);

const effortReq: EffortDecisionRequest = {
  requestId: "r",
  sessionId: idOf("session", "s"),
  currentEffort: "low",
  offeredEfforts: ["low", "high"],
  context: "c",
};

describe("ScriptedDecider", () => {
  test("nothing arranged is unavailable", async () => {
    const result = await new ScriptedDecider().decideEffort(effortReq);
    expect(!result.ok && result.error.code).toBe("unavailable");
  });

  test("decider failures can be arranged", async () => {
    const decider = new ScriptedDecider();
    decider.failNext("session", "unavailable");
    decider.failNext("effort", "timeout");
    const effort = await decider.decideEffort(effortReq);
    expect(!effort.ok && effort.error.code).toBe("timeout");
    const session = await decider.decideSession({} as never);
    expect(!session.ok && session.error.code).toBe("unavailable");
  });

  test("requests lists requests in order", async () => {
    const decider = new ScriptedDecider();
    const second = { ...effortReq, requestId: "r2" };
    await decider.decideEffort(effortReq);
    await decider.decideEffort(second);
    expect(decider.requests).toEqual([effortReq, second]);
  });

  test("same calls give same results", async () => {
    const run = async () => {
      const decider = new ScriptedDecider();
      decider.answerNext("effort", { effort: "high", reason: "x" });
      return [await decider.decideEffort(effortReq), await decider.decideEffort(effortReq)];
    };
    expect(await run()).toEqual(await run());
  });
});
