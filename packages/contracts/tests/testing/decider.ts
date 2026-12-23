import { describe, expect, test } from "bun:test";
import { idOf } from "../../src/kernel/ids.ts";
import { CAPABILITY_TAGS, OPERATING_TRAITS, type Effort } from "../../src/kernel/values.ts";
import type {
  BuildModeRequest,
  DeciderPort,
  EffortDecisionRequest,
  ModelScoringRequest,
  SessionDecisionRequest,
} from "../../src/ports/decider/port.ts";

type Kind = "session" | "effort" | "buildMode" | "scoring";

export type DeciderSubject = {
  decider: DeciderPort;
  backend: {
    answerNext(kind: Kind, answer: unknown): void;
    stallNext(kind: Kind): void;
  };
};

const modelA = { agentId: idOf("agent", "agent-a"), modelId: "model-1" };
const modelB = { agentId: idOf("agent", "agent-a"), modelId: "model-2" };
const EFFORTS_OFFERED: readonly Effort[] = ["low", "medium", "high", "xhigh"];

function sessionRequest(): SessionDecisionRequest {
  return {
    requestId: "req-session",
    role: "implementer",
    needs: [{ tag: "backend", weight: "core" }],
    mode: "standard",
    frontierAllowed: false,
    attempt: 1,
    triedModels: [],
    candidates: [
      { model: modelA, tier: "broad", scores: { backend: 0.7 } },
      { model: modelB, tier: "deep", scores: { backend: 0.9 }, costPerMTokens: 10 },
    ],
    offeredEfforts: EFFORTS_OFFERED,
    offeredTiers: ["basic", "broad", "deep"],
  };
}

function effortRequest(): EffortDecisionRequest {
  return {
    requestId: "req-effort",
    sessionId: idOf("session", "session-1"),
    currentEffort: "medium",
    offeredEfforts: EFFORTS_OFFERED,
    context: "The unit is harder than expected.",
  };
}

function buildModeRequest(): BuildModeRequest {
  return {
    requestId: "req-build",
    unitId: idOf("unit", "unit-1"),
    difficulty: "medium",
    tags: ["backend"],
    unitCount: 3,
    mainModel: modelA,
    mainContextUsage: 0.3,
  };
}

function scoringRequest(): ModelScoringRequest {
  return { requestId: "req-scoring", model: modelB };
}

function fullScores(value: number): Record<string, number> {
  return Object.fromEntries([...CAPABILITY_TAGS, ...OPERATING_TRAITS].map((k) => [k, value]));
}

const sessionAnswer = (model: { agentId: string; modelId: string }, effort: string) => ({
  model,
  effort,
  reason: "best fit",
});

function scoringAnswer(overrides: Record<string, unknown> = {}) {
  return {
    tier: "deep",
    scores: fullScores(0.6),
    reason: "observed",
    ...overrides,
  };
}

/** Behaviour every `DeciderPort` must satisfy; run against each adapter and fake. */
export function describeDeciderContract(
  label: string,
  setup: () => DeciderSubject | Promise<DeciderSubject>,
) {
  describe(`Decider contract: ${label}`, () => {
    test("a valid session answer returns the offered model and effort", async () => {
      const { decider, backend } = await setup();
      backend.answerNext("session", sessionAnswer(modelB, "high"));
      const result = await decider.decideSession(sessionRequest());
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.model).toEqual(modelB);
        expect(result.value.effort).toBe("high");
      }
    });

    test("a model that was not offered is invalid", async () => {
      const { decider, backend } = await setup();
      backend.answerNext(
        "session",
        sessionAnswer({ agentId: "agent-a", modelId: "other" }, "high"),
      );
      const result = await decider.decideSession(sessionRequest());
      expect(!result.ok && result.error.code).toBe("invalid-answer");
    });

    test("an effort that was not offered is invalid for a session", async () => {
      const { decider, backend } = await setup();
      backend.answerNext("session", sessionAnswer(modelA, "max"));
      const result = await decider.decideSession(sessionRequest());
      expect(!result.ok && result.error.code).toBe("invalid-answer");
    });

    test("an effort that was not offered is invalid for an effort decision", async () => {
      const { decider, backend } = await setup();
      backend.answerNext("effort", { effort: "max", reason: "more" });
      const result = await decider.decideEffort(effortRequest());
      expect(!result.ok && result.error.code).toBe("invalid-answer");
    });

    test("a valid effort answer is returned", async () => {
      const { decider, backend } = await setup();
      backend.answerNext("effort", { effort: "xhigh", reason: "harder" });
      const result = await decider.decideEffort(effortRequest());
      expect(result.ok && result.value.effort).toBe("xhigh");
    });

    test("effort probabilities are returned", async () => {
      const { decider, backend } = await setup();
      backend.answerNext("effort", {
        effort: "high",
        reason: "harder",
        probabilities: { low: 0.1, medium: 0.2, high: 0.3, xhigh: 0.4 },
      });
      const result = await decider.decideEffort(effortRequest());
      expect(result.ok && result.value.probabilities).toEqual({
        low: 0.1,
        medium: 0.2,
        high: 0.3,
        xhigh: 0.4,
      });
    });

    test("a build mode outside the set is invalid", async () => {
      const { decider, backend } = await setup();
      backend.answerNext("buildMode", { buildMode: "parallel", reason: "fast" });
      const result = await decider.decideBuildMode(buildModeRequest());
      expect(!result.ok && result.error.code).toBe("invalid-answer");
    });

    test("build mode subagent is returned", async () => {
      const { decider, backend } = await setup();
      backend.answerNext("buildMode", { buildMode: "subagent", reason: "isolated" });
      const result = await decider.decideBuildMode(buildModeRequest());
      expect(result.ok && result.value.buildMode).toBe("subagent");
    });

    test("a scoring answer is returned", async () => {
      const { decider, backend } = await setup();
      backend.answerNext("scoring", scoringAnswer());
      const result = await decider.scoreModel(scoringRequest());
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.tier).toBe("deep");
        expect(result.value.scores.speed).toBe(0.6);
      }
    });

    test("scoring carries the cache-breaking trait", async () => {
      const { decider, backend } = await setup();
      backend.answerNext("scoring", scoringAnswer({ effortChangeBreaksCache: true }));
      const withTrait = await decider.scoreModel(scoringRequest());
      expect(withTrait.ok && withTrait.value.effortChangeBreaksCache).toBe(true);
      backend.answerNext("scoring", scoringAnswer());
      const withoutTrait = await decider.scoreModel(scoringRequest());
      expect(withoutTrait.ok && withoutTrait.value.effortChangeBreaksCache).toBeUndefined();
    });

    test("scoring with a value outside its set is invalid", async () => {
      const { decider, backend } = await setup();
      backend.answerNext("scoring", scoringAnswer({ tier: "huge" }));
      const result = await decider.scoreModel(scoringRequest());
      expect(!result.ok && result.error.code).toBe("invalid-answer");
    });

    test("an incomplete scoring is invalid", async () => {
      const { decider, backend } = await setup();
      const { speed: _speed, ...rest } = fullScores(0.6);
      backend.answerNext("scoring", scoringAnswer({ scores: rest }));
      const result = await decider.scoreModel(scoringRequest());
      expect(!result.ok && result.error.code).toBe("invalid-answer");
    });

    test("a scoring with effortChangeBreaksCache outside boolean is invalid", async () => {
      const { decider, backend } = await setup();
      backend.answerNext("scoring", scoringAnswer({ effortChangeBreaksCache: "unknown" }));
      const result = await decider.scoreModel(scoringRequest());
      expect(!result.ok && result.error.code).toBe("invalid-answer");
    });

    test("a stalled backend times out", async () => {
      const { decider, backend } = await setup();
      backend.stallNext("session");
      const result = await decider.decideSession(sessionRequest());
      expect(!result.ok && result.error.code).toBe("timeout");
    });
  });
}
