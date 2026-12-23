import { describe, expect, test } from "bun:test";
import { idOf } from "../../../src/kernel/ids.ts";
import { CAPABILITY_TAGS, OPERATING_TRAITS } from "../../../src/kernel/values.ts";
import {
  TIMELINE_INPUT_MAX_CHARS,
  TIMELINE_MAX_EVENTS,
  TIMELINE_MAX_TURNS,
  TIMELINE_REPORT_MAX_CHARS,
  type BuildModeRequest,
  type EffortDecisionRequest,
  type ModelScoringRequest,
} from "../../../src/ports/decider/port.ts";
import type { SessionDecisionRequest } from "../../../src/ports/decider/port.ts";
import {
  validateBuildModeDecision,
  validateEffortDecision,
  validateModelScoring,
  validateSessionDecision,
} from "../../../src/ports/decider/validate.ts";

const modelA = { agentId: idOf("agent", "a"), modelId: "m1" };
const modelB = { agentId: idOf("agent", "a"), modelId: "m2" };

const sessionReq: SessionDecisionRequest = {
  requestId: "r1",
  role: "implementer",
  needs: [],
  mode: "standard",
  frontierAllowed: false,
  attempt: 1,
  triedModels: [],
  candidates: [
    { model: modelA, tier: "broad", scores: {} },
    { model: modelB, tier: "deep", scores: {} },
  ],
  offeredEfforts: ["low", "medium", "high"],
  offeredTiers: ["basic", "broad", "deep"],
};
const effortReq: EffortDecisionRequest = {
  requestId: "r2",
  sessionId: idOf("session", "s1"),
  currentEffort: "low",
  offeredEfforts: ["low", "high"],
  context: "c",
};
const buildReq: BuildModeRequest = {
  requestId: "r3",
  unitId: idOf("unit", "u1"),
  difficulty: "low",
  tags: [],
  unitCount: 1,
  mainModel: modelA,
  mainContextUsage: 0.1,
};
const scoreReq: ModelScoringRequest = { requestId: "r4", model: modelA };

const allScores = Object.fromEntries(
  [...CAPABILITY_TAGS, ...OPERATING_TRAITS].map((k) => [k, 0.5]),
);
const scoring = { tier: "deep", scores: allScores, reason: "r" };

function code(r: { ok: boolean; error?: { code: string } }) {
  return r.ok ? "ok" : r.error?.code;
}

describe("validateSessionDecision", () => {
  const good = { model: { agentId: "a", modelId: "m2" }, effort: "high", reason: "fits" };
  test("offered model and effort is ok", () => {
    const r = validateSessionDecision(sessionReq, good);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value).toEqual({ model: modelB, effort: "high", reason: "fits" });
  });
  const withProbs = {
    ...good,
    tier: "deep",
    tierProbabilities: { basic: 0.2, broad: 0.5, deep: 0.3 },
    modelProbabilities: [0.7, 0.3],
    effortProbabilities: { low: 0.1, medium: 0.3, high: 0.6 },
  };
  test("session answer carries probabilities", () => {
    const r = validateSessionDecision(sessionReq, withProbs);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.tier).toBe("deep");
      expect(r.value.tierProbabilities).toEqual(withProbs.tierProbabilities);
      expect(r.value.modelProbabilities).toEqual([0.7, 0.3]);
      expect(r.value.effortProbabilities).toEqual(withProbs.effortProbabilities);
    }
    const plain = validateSessionDecision(sessionReq, good);
    expect(plain.ok && plain.value.tier).toBeUndefined();
    expect(plain.ok && plain.value.tierProbabilities).toBeUndefined();
  });
  test("invalid session probabilities are invalid", () => {
    const bad = [
      { ...withProbs, tier: "frontier" },
      { ...withProbs, tierProbabilities: { basic: 0.2, broad: 0.5, frontier: 0.3 } },
      { ...withProbs, tierProbabilities: { basic: 0.2, broad: 0.5, deep: 1.5 } },
      { ...withProbs, modelProbabilities: [1] },
      { ...withProbs, modelProbabilities: [0.5, Number.NaN] },
      { ...withProbs, effortProbabilities: { low: 0.1, high: 0.9 } },
      { ...withProbs, effort: undefined },
    ];
    for (const answer of bad) {
      expect(code(validateSessionDecision(sessionReq, answer))).toBe("invalid-answer");
    }
  });
  test("session answer carries risk probabilities", () => {
    const r = validateSessionDecision(sessionReq, {
      ...good,
      riskProbabilities: { irreversible: 0.8 },
    });
    expect(r.ok && r.value.riskProbabilities).toEqual({ irreversible: 0.8 });
    const plain = validateSessionDecision(sessionReq, good);
    expect(plain.ok && plain.value.riskProbabilities).toBeUndefined();
  });
  test("invalid risk probabilities are invalid", () => {
    const bad = [
      { ...good, riskProbabilities: { security: 1.4 } },
      { ...good, riskProbabilities: { other: 0.2 } },
      { ...good, riskProbabilities: 0.5 },
    ];
    for (const answer of bad) {
      expect(code(validateSessionDecision(sessionReq, answer))).toBe("invalid-answer");
    }
  });
  test("unoffered model", () => {
    const r = validateSessionDecision(sessionReq, {
      ...good,
      model: { agentId: "a", modelId: "zz" },
    });
    expect(code(r)).toBe("invalid-answer");
  });
  test("unoffered effort", () => {
    expect(code(validateSessionDecision(sessionReq, { ...good, effort: "xhigh" }))).toBe(
      "invalid-answer",
    );
  });
  test("non-object answer", () => {
    expect(code(validateSessionDecision(sessionReq, "nope"))).toBe("invalid-answer");
    expect(code(validateSessionDecision(sessionReq, null))).toBe("invalid-answer");
  });
  test("missing reason", () => {
    expect(code(validateSessionDecision(sessionReq, { ...good, reason: 3 }))).toBe(
      "invalid-answer",
    );
  });
});

describe("validateEffortDecision", () => {
  test("offered effort ok", () => {
    const r = validateEffortDecision(effortReq, { effort: "high", reason: "x" });
    expect(r.ok && r.value).toEqual({ effort: "high", reason: "x" });
  });
  test("unoffered effort invalid", () => {
    expect(code(validateEffortDecision(effortReq, { effort: "medium", reason: "x" }))).toBe(
      "invalid-answer",
    );
  });
  test("missing reason invalid", () => {
    expect(code(validateEffortDecision(effortReq, { effort: "low" }))).toBe("invalid-answer");
  });
  test("offered probabilities are returned", () => {
    const r = validateEffortDecision(effortReq, {
      effort: "high",
      reason: "x",
      probabilities: { low: 0.4, high: 0.6 },
    });
    expect(r.ok && r.value).toEqual({
      effort: "high",
      reason: "x",
      probabilities: { low: 0.4, high: 0.6 },
    });
  });
  test("no probabilities returns none", () => {
    const r = validateEffortDecision(effortReq, { effort: "high", reason: "x" });
    expect(r.ok && "probabilities" in r.value).toBe(false);
  });
  test("probabilities missing an offered key invalid", () => {
    const r = validateEffortDecision(effortReq, {
      effort: "low",
      reason: "x",
      probabilities: { low: 1 },
    });
    expect(code(r)).toBe("invalid-answer");
  });
  test("probabilities naming an unoffered key invalid", () => {
    const r = validateEffortDecision(effortReq, {
      effort: "low",
      reason: "x",
      probabilities: { low: 0.5, high: 0.3, medium: 0.2 },
    });
    expect(code(r)).toBe("invalid-answer");
  });
  test("probability above 1 invalid", () => {
    const r = validateEffortDecision(effortReq, {
      effort: "low",
      reason: "x",
      probabilities: { low: 1.2, high: -0.2 },
    });
    expect(code(r)).toBe("invalid-answer");
  });
  test("NaN probability invalid", () => {
    const r = validateEffortDecision(effortReq, {
      effort: "low",
      reason: "x",
      probabilities: { low: Number.NaN, high: 0.5 },
    });
    expect(code(r)).toBe("invalid-answer");
  });

  const answered = { effort: "high", reason: "x" };
  const probabilities = { low: 0.4, high: 0.6 };

  test("effort answer carries risk probabilities", () => {
    const riskProbabilities = { security: 0.9 };
    for (const answer of [
      { ...answered, riskProbabilities },
      { ...answered, probabilities, riskProbabilities },
    ]) {
      const r = validateEffortDecision(effortReq, answer);
      expect(r.ok && r.value.riskProbabilities).toEqual(riskProbabilities);
    }
    const plain = validateEffortDecision(effortReq, { ...answered, probabilities });
    expect(plain.ok).toBe(true);
    expect(plain.ok && "riskProbabilities" in plain.value).toBe(false);
  });

  test("invalid effort risk probabilities are invalid", () => {
    for (const riskProbabilities of [{ security: 1.4 }, { other: 0.2 }, 0.5]) {
      expect(code(validateEffortDecision(effortReq, { ...answered, riskProbabilities }))).toBe(
        "invalid-answer",
      );
      expect(
        code(validateEffortDecision(effortReq, { ...answered, probabilities, riskProbabilities })),
      ).toBe("invalid-answer");
    }
  });
});

describe("validateBuildModeDecision", () => {
  test("subagent ok", () => {
    expect(code(validateBuildModeDecision(buildReq, { buildMode: "subagent", reason: "x" }))).toBe(
      "ok",
    );
  });
  test("parallel invalid", () => {
    expect(code(validateBuildModeDecision(buildReq, { buildMode: "parallel", reason: "x" }))).toBe(
      "invalid-answer",
    );
  });
});

describe("validateModelScoring", () => {
  test("complete scoring ok", () => {
    const r = validateModelScoring(scoreReq, { ...scoring, extra: 1 });
    expect(r.ok).toBe(true);
    if (r.ok) expect(Object.keys(r.value).toSorted()).toEqual(["reason", "scores", "tier"]);
  });
  test("true and false cache-breaking trait accepted and kept", () => {
    const t = validateModelScoring(scoreReq, { ...scoring, effortChangeBreaksCache: true });
    expect(t.ok && t.value.effortChangeBreaksCache).toBe(true);
    const f = validateModelScoring(scoreReq, { ...scoring, effortChangeBreaksCache: false });
    expect(f.ok && f.value.effortChangeBreaksCache).toBe(false);
  });
  test("absent cache-breaking trait is ok and omitted", () => {
    const r = validateModelScoring(scoreReq, scoring);
    expect(r.ok).toBe(true);
    if (r.ok) expect("effortChangeBreaksCache" in r.value).toBe(false);
  });
  test("unknown cache-breaking trait value is invalid", () => {
    expect(
      code(validateModelScoring(scoreReq, { ...scoring, effortChangeBreaksCache: "unknown" })),
    ).toBe("invalid-answer");
  });
  test("missing score", () => {
    const { speed: _drop, ...rest } = allScores;
    expect(code(validateModelScoring(scoreReq, { ...scoring, scores: rest }))).toBe(
      "invalid-answer",
    );
  });
  test("score out of range", () => {
    expect(
      code(validateModelScoring(scoreReq, { ...scoring, scores: { ...allScores, speed: 1.2 } })),
    ).toBe("invalid-answer");
  });
  test("bad tier", () => {
    expect(code(validateModelScoring(scoreReq, { ...scoring, tier: "huge" }))).toBe(
      "invalid-answer",
    );
  });
  test("bad cache flag", () => {
    expect(
      code(validateModelScoring(scoreReq, { ...scoring, effortChangeBreaksCache: "maybe" })),
    ).toBe("invalid-answer");
  });
  test("missing reason", () => {
    expect(code(validateModelScoring(scoreReq, { ...scoring, reason: undefined }))).toBe(
      "invalid-answer",
    );
  });
});

describe("effort decision request work context", () => {
  const at = new Date("2026-12-16T00:00:00.000Z");
  const brief = { kind: "implementer" as const, title: "t" };
  const answer = { effort: "high", reason: "r" };

  test("effort request with work context validates", () => {
    const req: EffortDecisionRequest = {
      ...effortReq,
      role: "main",
      phaseKind: "build",
      brief,
      events: { events: [{ type: "attempt", round: 1, outcome: "red", at }], truncated: false },
    };
    expect(code(validateEffortDecision(req, answer))).toBe("ok");
  });

  test("effort request without work context still validates", () => {
    expect(code(validateEffortDecision(effortReq, answer))).toBe("ok");
  });

  test("timeline bounds are 20 events and 500 characters", () => {
    expect(TIMELINE_MAX_EVENTS).toBe(20);
    expect(TIMELINE_INPUT_MAX_CHARS).toBe(500);
    expect(TIMELINE_MAX_TURNS).toBe(5);
    expect(TIMELINE_REPORT_MAX_CHARS).toBe(300);
  });
});
