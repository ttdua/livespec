import { describe, expect, test } from "bun:test";
import {
  idOf,
  type BuildModeRequest,
  type EffortDecisionRequest,
  type ModelScoringRequest,
  type SessionDecisionRequest,
} from "@livespec/contracts";
import { CAPABILITY_TAGS, OPERATING_TRAITS } from "@livespec/contracts";
import { MODE_TARGETS } from "@livespec/decider";
import { encodeDeciderContext } from "./context.ts";
import { fromAnswers, toQuestions } from "./wire.ts";
import { defined } from "../testing/defined.ts";

const A = { agentId: idOf("agent", "agent-a"), modelId: "m-a" };
const B = { agentId: idOf("agent", "agent-b"), modelId: "m-b" };

const session: SessionDecisionRequest = {
  requestId: "r1",
  role: "implementer",
  phaseKind: "build",
  needs: [{ tag: "backend", weight: "core" }],
  mode: "standard",
  frontierAllowed: false,
  attempt: 2,
  triedModels: [B],
  implementerModel: A,
  candidates: [
    { model: A, tier: "broad", scores: { backend: 0.8 }, costPerMTokens: 3 },
    { model: B, tier: "deep", scores: { backend: 0.9 } },
  ],
  offeredEfforts: ["low", "high"],
  offeredTiers: ["basic", "broad", "deep"],
  context: encodeDeciderContext({
    targetMix: MODE_TARGETS.standard,
    riskSignals: ["payments"],
    reviewerIndependence: false,
    triggers: [],
  }),
};

const effort: EffortDecisionRequest = {
  requestId: "r2",
  sessionId: idOf("session", "s1"),
  currentEffort: "medium",
  offeredEfforts: ["low", "medium", "high", "xhigh"],
  context: "",
};

const buildMode: BuildModeRequest = {
  requestId: "r3",
  unitId: idOf("unit", "u1"),
  difficulty: "high",
  tags: ["backend"],
  unitCount: 3,
  mainModel: A,
  mainContextUsage: 0.4,
};

const scoring: ModelScoringRequest = { requestId: "r4", model: A };

const probs = (keys: readonly string[], v = 0.25) => Object.fromEntries(keys.map((k) => [k, v]));
const pick = (c: string, keys: readonly string[]) => ({
  type: "choice",
  choice: c,
  confidence: 0.1,
  probabilities: probs(keys),
});

describe("toQuestions", () => {
  test("session: choice over candidate ids and over offered efforts", () => {
    const w = toQuestions("session", session);
    expect(w.questions["model"]?.type).toBe("choice");
    expect(Object.keys(defined(w.questions["model"]).criteria)).toEqual([
      "agent-a/m-a",
      "agent-b/m-b",
    ]);
    expect(Object.keys(defined(w.questions["effort"]).criteria)).toEqual(["low", "high"]);
  });

  test("three questions are asked", () => {
    const w = toQuestions("session", session);
    expect(Object.keys(w.questions)).toEqual(["tier", "model", "effort"]);
    expect(Object.keys(defined(w.questions["tier"]).criteria)).toEqual(["basic", "broad", "deep"]);
    expect(Object.keys(defined(w.questions["model"]).criteria)).toHaveLength(2);
    expect(Object.keys(defined(w.questions["effort"]).criteria)).toEqual(["low", "high"]);
    const frontier = toQuestions("session", {
      ...session,
      frontierAllowed: true,
      offeredTiers: ["basic", "broad", "deep", "frontier"],
    });
    expect(Object.keys(defined(frontier.questions["tier"]).criteria)).toContain("frontier");
  });

  test("session state holds profile, mode, frontier, attempt, tried, implementer, candidates, context", () => {
    const { state } = toQuestions("session", session);
    expect(state).toMatchObject({
      workProfile: { role: "implementer", phaseKind: "build", needs: session.needs },
      mode: "standard",
      frontierAllowed: false,
      attempt: 2,
      triedModels: ["agent-b/m-b"],
      implementerModel: "agent-a/m-a",
      targetMix: MODE_TARGETS.standard,
      riskSignals: ["payments"],
    });
    const listed = state["candidates"];
    expect(Array.isArray(listed) ? listed[0] : undefined).toEqual({
      id: "agent-a/m-a",
      tier: "broad",
      scores: { backend: 0.8 },
      costPerMTokens: 3,
    });
  });

  test("risk signals change only state", () => {
    const other = {
      ...session,
      context: encodeDeciderContext({
        targetMix: MODE_TARGETS.standard,
        riskSignals: [],
        reviewerIndependence: false,
        triggers: [],
      }),
    };
    const a = toQuestions("session", session);
    const b = toQuestions("session", other);
    expect(a.questions).toEqual(b.questions);
    expect(a.state).not.toEqual(b.state);
  });

  test("Effort request carries the batch", () => {
    const triggers = [
      { kind: "chat" as const, text: "this turned out to be a security fix" },
      { kind: "ci-failed" as const, text: "unit tests failed on main" },
    ];
    const w = toQuestions("effort", {
      ...effort,
      context: encodeDeciderContext({
        targetMix: MODE_TARGETS.standard,
        riskSignals: [],
        reviewerIndependence: false,
        triggers,
      }),
    });
    expect(w.state["triggers"]).toEqual([
      { kind: "chat", text: "this turned out to be a security fix" },
      { kind: "ci-failed", text: "unit tests failed on main" },
    ]);
  });

  test("session state carries no triggers", () => {
    const { state } = toQuestions("session", {
      ...session,
      context: encodeDeciderContext({
        targetMix: MODE_TARGETS.standard,
        riskSignals: [],
        reviewerIndependence: false,
        triggers: [{ kind: "chat", text: "x" }],
      }),
    });
    expect(state).not.toHaveProperty("triggers");
  });

  test("independence setting is sent as context", () => {
    const withFlag = (reviewerIndependence: boolean) =>
      toQuestions("session", {
        ...session,
        context: encodeDeciderContext({
          targetMix: MODE_TARGETS.standard,
          riskSignals: ["payments"],
          reviewerIndependence,
          triggers: [],
        }),
      });
    const on = withFlag(true);
    const off = withFlag(false);
    expect(on.state["reviewerIndependence"]).toBe(true);
    expect(off.state["reviewerIndependence"]).toBe(false);
    expect(on.questions).toEqual(off.questions);
  });

  test("effort: offered efforts exactly, never max", () => {
    const w = toQuestions("effort", effort);
    expect(Object.keys(defined(w.questions["effort"]).criteria)).toEqual([
      ...effort.offeredEfforts,
    ]);
  });

  test("build-mode: choice over build modes", () => {
    const w = toQuestions("build-mode", buildMode);
    expect(Object.keys(defined(w.questions["buildMode"]).criteria)).toEqual(["inline", "subagent"]);
  });

  test("scoring: tier choice and one noul per tag and trait", () => {
    const w = toQuestions("scoring", scoring);
    expect(w.questions["tier"]?.type).toBe("choice");
    const nouls = Object.entries(w.questions).filter(([, q]) => q.type === "noul");
    expect(nouls.map(([k]) => k)).toEqual([...CAPABILITY_TAGS, ...OPERATING_TRAITS]);
  });
});

describe("fromAnswers", () => {
  test("session returns the request's candidate", () => {
    const r = fromAnswers("session", session, {
      model: pick("agent-b/m-b", ["agent-a/m-a", "agent-b/m-b"]),
      effort: pick("high", ["low", "high"]),
    });
    expect(r.ok && r.value.model).toBe(defined(session.candidates[1]).model);
    expect(r.ok && r.value.effort).toBe("high");
  });

  test("probabilities are read from the answer", () => {
    const ids = ["agent-a/m-a", "agent-b/m-b"];
    const r = fromAnswers("session", session, {
      tier: pick("broad", ["basic", "broad", "deep"]),
      model: {
        ...pick("agent-b/m-b", ids),
        probabilities: { "agent-a/m-a": 0.2, "agent-b/m-b": 0.7 },
      },
      effort: pick("high", ["low", "high"]),
    });
    expect(r.ok && r.value.tier).toBe("broad");
    expect(r.ok && r.value.tierProbabilities).toEqual(probs(["basic", "broad", "deep"]));
    expect(r.ok && r.value.modelProbabilities).toEqual([0.2, 0.7]);
    expect(r.ok && r.value.effortProbabilities).toEqual(probs(["low", "high"]));
  });

  test("effort choice carries probabilities", () => {
    const r = fromAnswers("effort", effort, { effort: pick("high", effort.offeredEfforts) });
    expect(r.ok && r.value.probabilities).toEqual(probs(effort.offeredEfforts));
  });

  test("effort answer without probabilities is ok and has none", () => {
    const r = fromAnswers("effort", effort, { effort: { type: "choice", choice: "high" } });
    expect(r.ok && r.value.effort).toBe("high");
    expect(r.ok && "probabilities" in r.value).toBe(false);
  });

  test("session and build-mode answers without probabilities are ok", () => {
    const s = fromAnswers("session", session, {
      model: { type: "choice", choice: "agent-a/m-a" },
      effort: { type: "choice", choice: "low" },
    });
    expect(s.ok).toBe(true);
    const b = fromAnswers("build-mode", buildMode, {
      buildMode: { type: "choice", choice: "inline" },
    });
    expect(b.ok).toBe(true);
  });

  test("choice outside the options is invalid-answer", () => {
    const r = fromAnswers("effort", effort, { effort: pick("max", effort.offeredEfforts) });
    expect(!r.ok && r.error.code).toBe("invalid-answer");
  });

  test.each([
    ["wrong keys", { type: "choice", choice: "low", probabilities: { low: 1 } }],
    [
      "out of range",
      { type: "choice", choice: "low", probabilities: probs(effort.offeredEfforts, 2) },
    ],
    ["wrong type", { type: "noul", noul: 0.5 }],
    ["not object", 5],
  ])("malformed effort answer %s", (_n, answer) => {
    const r = fromAnswers("effort", effort, { effort: answer });
    expect(!r.ok && r.error.code).toBe("invalid-answer");
  });

  test("build-mode", () => {
    const r = fromAnswers("build-mode", buildMode, {
      buildMode: pick("subagent", ["inline", "subagent"]),
    });
    expect(r.ok && r.value.buildMode).toBe("subagent");
  });

  const scoredAnswers = (noul: unknown) => ({
    tier: pick("deep", ["basic", "broad", "deep", "frontier"]),
    ...Object.fromEntries(
      [...CAPABILITY_TAGS, ...OPERATING_TRAITS].map((k) => [k, { type: "noul", noul }]),
    ),
  });

  test("scoring maps noul values to scores", () => {
    const r = fromAnswers("scoring", scoring, scoredAnswers(0.7));
    expect(r.ok && r.value.tier).toBe("deep");
    expect(r.ok && r.value.scores.backend).toBe(0.7);
  });

  test("scoring tier without probabilities is ok", () => {
    const r = fromAnswers("scoring", scoring, {
      ...scoredAnswers(0.5),
      tier: { type: "choice", choice: "deep" },
    });
    expect(r.ok && r.value.tier).toBe("deep");
  });

  test.each([[2], [Number.NaN], ["x"]])("malformed noul %p", (v) => {
    const r = fromAnswers("scoring", scoring, scoredAnswers(v));
    expect(!r.ok && r.error.code).toBe("invalid-answer");
  });

  test("answers not an object", () => {
    const r = fromAnswers("effort", effort, null);
    expect(!r.ok && r.error.code).toBe("invalid-answer");
  });
});
