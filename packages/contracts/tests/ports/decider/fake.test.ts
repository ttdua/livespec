import { describe, expect, test } from "bun:test";
import { idOf } from "../../../src/kernel/ids.ts";
import { describeDeciderContract, type DeciderSubject } from "../../testing/decider.ts";
import { ScriptedDecider } from "./fake.ts";
import type {
  EffortDecisionRequest,
  SessionDecisionRequest,
} from "../../../src/ports/decider/port.ts";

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
    const session = await decider.decideSession({
      requestId: "r",
      role: "implementer",
      needs: [],
      mode: "standard",
      frontierAllowed: false,
      attempt: 1,
      triedModels: [],
      candidates: [],
      offeredEfforts: ["low"],
      offeredTiers: ["basic", "broad", "deep"],
    });
    expect(!session.ok && session.error.code).toBe("unavailable");
  });

  test("requests lists requests in order", async () => {
    const decider = new ScriptedDecider();
    const second = { ...effortReq, requestId: "r2" };
    await decider.decideEffort(effortReq);
    await decider.decideEffort(second);
    expect(decider.requests).toEqual([effortReq, second]);
  });

  test("a recorded request is a copy, not the caller's object", async () => {
    const decider = new ScriptedDecider();
    const req = { ...effortReq, offeredEfforts: [...effortReq.offeredEfforts] };
    decider.answerNext("effort", { effort: "high", reason: "x" });
    await decider.decideEffort(req);
    req.offeredEfforts.push("max");
    expect(decider.requests).toEqual([effortReq]);
  });

  test("a returned decision is a copy, not shared with the request", async () => {
    const decider = new ScriptedDecider();
    const agent = idOf("agent", "a");
    const req: SessionDecisionRequest = {
      requestId: "r",
      role: "implementer",
      needs: [{ tag: "backend", weight: "core" }],
      mode: "standard",
      frontierAllowed: false,
      attempt: 1,
      triedModels: [],
      candidates: [{ model: { agentId: agent, modelId: "m" }, tier: "deep", scores: {} }],
      offeredEfforts: ["low"],
      offeredTiers: ["basic", "broad", "deep"],
    };
    decider.answerNext("session", {
      model: { agentId: "a", modelId: "m" },
      effort: "low",
      reason: "x",
    });
    const result = await decider.decideSession(req);
    if (!result.ok) throw new Error("expected ok");
    Reflect.set(result.value.model, "modelId", "changed");
    expect(req.candidates[0]?.model.modelId).toBe("m");
  });

  test("fake returns the session probabilities", async () => {
    const decider = new ScriptedDecider();
    const req: SessionDecisionRequest = {
      requestId: "r",
      role: "implementer",
      needs: [],
      mode: "standard",
      frontierAllowed: false,
      attempt: 1,
      triedModels: [],
      candidates: [
        { model: { agentId: idOf("agent", "a"), modelId: "m" }, tier: "deep", scores: {} },
      ],
      offeredEfforts: ["low", "high"],
      offeredTiers: ["basic", "broad", "deep"],
    };
    const arranged = {
      model: { agentId: "a", modelId: "m" },
      effort: "low",
      reason: "x",
      tier: "deep",
      tierProbabilities: { basic: 0.1, broad: 0.2, deep: 0.7 },
      modelProbabilities: [1],
      effortProbabilities: { low: 0.6, high: 0.4 },
    };
    decider.answerNext("session", arranged);
    const result = await decider.decideSession(req);
    if (!result.ok) throw new Error("expected ok");
    expect(result.value.tier).toBe("deep");
    expect(result.value.tierProbabilities).toEqual(arranged.tierProbabilities);
    expect(result.value.tierProbabilities).not.toBe(arranged.tierProbabilities);
    expect(result.value.modelProbabilities).toEqual([1]);
    expect(result.value.effortProbabilities).toEqual(arranged.effortProbabilities);
  });

  test("fake returns the risk probabilities", async () => {
    const decider = new ScriptedDecider();
    const req: SessionDecisionRequest = {
      requestId: "r",
      role: "implementer",
      needs: [],
      mode: "standard",
      frontierAllowed: false,
      attempt: 1,
      triedModels: [],
      candidates: [
        { model: { agentId: idOf("agent", "a"), modelId: "m" }, tier: "deep", scores: {} },
      ],
      offeredEfforts: ["low", "high"],
      offeredTiers: ["basic", "broad", "deep"],
    };
    const arranged = {
      model: { agentId: "a", modelId: "m" },
      effort: "low",
      reason: "x",
      riskProbabilities: { irreversible: 0.8, security: 0.1 },
    };
    decider.answerNext("session", arranged);
    const result = await decider.decideSession(req);
    if (!result.ok) throw new Error("expected ok");
    expect(result.value.riskProbabilities).toEqual(arranged.riskProbabilities);
    expect(result.value.riskProbabilities).not.toBe(arranged.riskProbabilities);
  });

  test("a returned effort decision carries probabilities as a copy", async () => {
    const decider = new ScriptedDecider();
    const arranged = {
      effort: "high",
      reason: "x",
      probabilities: { low: 0.2, high: 0.8 },
    };
    decider.answerNext("effort", arranged);
    const result = await decider.decideEffort(effortReq);
    arranged.probabilities.high = 0.1;
    expect(result.ok && result.value.probabilities).toEqual({ low: 0.2, high: 0.8 });
  });

  test("fake returns the risk probabilities of an effort answer", async () => {
    const decider = new ScriptedDecider();
    const arranged = {
      effort: "high",
      reason: "x",
      riskProbabilities: { irreversible: 0.2, security: 0.9 },
    };
    decider.answerNext("effort", arranged);
    const result = await decider.decideEffort(effortReq);
    if (!result.ok) throw new Error("expected ok");
    expect(result.value.riskProbabilities).toEqual(arranged.riskProbabilities);
    expect(result.value.riskProbabilities).not.toBe(arranged.riskProbabilities);
  });

  test("Fake keeps the brief of a session request", async () => {
    const decider = new ScriptedDecider();
    const req: SessionDecisionRequest = {
      requestId: "r",
      role: "scout",
      needs: [],
      mode: "standard",
      frontierAllowed: false,
      attempt: 1,
      triedModels: [],
      candidates: [],
      offeredEfforts: ["low"],
      offeredTiers: ["basic"],
      brief: { kind: "scout", question: "Q" },
      facts: { difficulty: "high", files: ["a.ts"] },
    };
    decider.answerNext("session", {
      model: { agentId: "a", modelId: "m" },
      effort: "low",
      reason: "x",
    });
    await decider.decideSession(req);
    expect(decider.requests[0]).toEqual(req);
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
