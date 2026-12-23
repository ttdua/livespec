import { describe, expect, test } from "bun:test";
import {
  idOf,
  type BuildModeRequest,
  type EffortDecisionRequest,
  type ModelScoringRequest,
  type SessionDecisionRequest,
} from "@livespec/contracts";
import { CAPABILITY_TAGS, OPERATING_TRAITS } from "@livespec/contracts";
import { MODE_TARGETS, RISK_SIGNAL_MEANINGS } from "@livespec/decider";
import { encodeDeciderContext } from "../../src/domain/context.ts";
import { SESSION_RUBRIC } from "../../src/domain/rubric.ts";
import type { ModelQuestion } from "../../src/domain/model-question.ts";
import { fromAnswers, toQuestions } from "../../src/domain/wire.ts";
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
    riskSignals: ["migration"],
    reviewerIndependence: false,
    triggers: [],
  }),
};

const MEANT = { signal: "migration", means: RISK_SIGNAL_MEANINGS.migration };

const withContext = <T extends { context?: string }>(r: T, riskSignals: string[]): T => ({
  ...r,
  context: encodeDeciderContext({
    targetMix: MODE_TARGETS.standard,
    riskSignals,
    reviewerIndependence: false,
    triggers: [],
  }),
});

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
const recordOf = (v: unknown): Record<string, unknown> => defined(v as Record<string, unknown>);
const levels = (q: { criteria: unknown } | undefined): readonly unknown[] => {
  const c = defined(q).criteria;
  if (!Array.isArray(c)) throw new Error("criteria is not a level list");
  return c;
};
const score = (keys: readonly string[], values: readonly number[]) => ({
  type: "score",
  score: 1,
  confidence: 0.5,
  probabilities: Object.fromEntries(keys.map((_k, i) => [String(i), values[i]])),
});
const pick = (c: string, keys: readonly string[]) => ({
  type: "choice",
  choice: c,
  confidence: 0.1,
  probabilities: probs(keys),
});

describe("toQuestions", () => {
  test("session: choice over candidate ids, score over offered efforts", () => {
    const w = toQuestions("session", session);
    expect(w.questions["model"]?.type).toBe("choice");
    expect(Object.keys(defined(w.questions["model"]).criteria)).toEqual([
      "agent-a/m-a",
      "agent-b/m-b",
    ]);
    expect(levels(w.questions["effort"])).toHaveLength(2);
  });

  test("three questions are asked", () => {
    const w = toQuestions("session", session);
    expect(Object.keys(w.questions)).toEqual([
      "tier",
      "model",
      "effort",
      "risk:irreversible",
      "risk:security",
    ]);
    expect(levels(w.questions["tier"])).toHaveLength(3);
    expect(Object.keys(defined(w.questions["model"]).criteria)).toHaveLength(2);
    expect(levels(w.questions["effort"])).toHaveLength(2);
  });

  test("tier and effort are score questions under the rubric", () => {
    const { questions } = toQuestions("session", session);
    expect(questions["tier"]).toEqual({
      type: "score",
      instructions: SESSION_RUBRIC.tierInstruction,
      criteria: [SESSION_RUBRIC.tiers.basic, SESSION_RUBRIC.tiers.broad, SESSION_RUBRIC.tiers.deep],
    });
    expect(questions["effort"]?.type).toBe("score");
    expect(questions["effort"]?.instructions).toEqual(SESSION_RUBRIC.effortInstruction);
    expect(questions["model"]?.type).toBe("choice");
  });

  test("risk questions are noul questions under the rubric", () => {
    const { questions } = toQuestions("session", session);
    for (const key of ["irreversible", "security"] as const) {
      expect(questions[`risk:${key}`]).toEqual({
        type: "noul",
        instructions: SESSION_RUBRIC.risks[key].instructions,
        criteria: SESSION_RUBRIC.risks[key].criteria,
      });
    }
  });

  test("an unknown signal name is dropped", () => {
    const { state } = toQuestions("session", withContext(session, ["touches-auth", "migration"]));
    expect(state["riskSignals"]).toEqual([MEANT]);
  });

  test("matched paths are sent nowhere else in state", () => {
    const path = "db/migrations/002_add.ts";
    const { state } = toQuestions("session", {
      ...withContext(session, ["migration"]),
      facts: { files: [path] },
    });
    expect(JSON.stringify({ ...state, facts: undefined })).not.toContain(path);
  });

  test("Effort request carries signals and the risk questions", () => {
    const w = toQuestions("effort", withContext(effort, ["migration", "payments"]));
    expect(w.state["riskSignals"]).toEqual([MEANT]);
    expect(Object.keys(w.questions)).toEqual(["effort", "risk:irreversible", "risk:security"]);
  });

  test("Creation and re-decision share the risk questions", () => {
    const e = toQuestions("effort", effort).questions;
    const s = toQuestions("session", session).questions;
    for (const key of ["risk:irreversible", "risk:security"]) {
      expect(e[key]).toBeDefined();
      expect(e[key]).toEqual(s[key]);
    }
  });

  test("levels are anchored and ordered", () => {
    const full = toQuestions("session", {
      ...session,
      offeredTiers: ["deep", "basic", "broad"],
      offeredEfforts: ["xhigh", "low", "medium", "high"],
    });
    expect(levels(full.questions["tier"])).toEqual([
      SESSION_RUBRIC.tiers.basic,
      SESSION_RUBRIC.tiers.broad,
      SESSION_RUBRIC.tiers.deep,
    ]);
    expect(levels(full.questions["effort"])).toEqual([
      SESSION_RUBRIC.efforts.low,
      SESSION_RUBRIC.efforts.medium,
      SESSION_RUBRIC.efforts.high,
      SESSION_RUBRIC.efforts.xhigh,
    ]);
  });

  test("only offered levels are sent", () => {
    const w = toQuestions("session", {
      ...session,
      frontierAllowed: true,
      offeredTiers: ["basic", "broad", "deep", "frontier"],
      offeredEfforts: ["low", "high", "xhigh"],
    });
    expect(levels(w.questions["effort"])).toEqual([
      SESSION_RUBRIC.efforts.low,
      SESSION_RUBRIC.efforts.high,
      SESSION_RUBRIC.efforts.xhigh,
    ]);
    expect(levels(w.questions["tier"]).at(-1)).toEqual(SESSION_RUBRIC.tiers.frontier);
  });

  test("a single offered level is not asked", () => {
    const w = toQuestions("session", { ...session, offeredEfforts: ["high"] });
    expect(Object.keys(w.questions)).toEqual([
      "tier",
      "model",
      "risk:irreversible",
      "risk:security",
    ]);
    const t = toQuestions("session", { ...session, offeredTiers: ["deep"] });
    expect(Object.keys(t.questions)).toEqual([
      "model",
      "effort",
      "risk:irreversible",
      "risk:security",
    ]);
  });

  test("brief and facts reach the entry", () => {
    const { state } = toQuestions("session", {
      ...session,
      brief: { kind: "scout", question: "where?" },
      facts: { difficulty: "high", risky: true },
    });
    expect(state["work"]).toEqual({ kind: "scout", question: "where?" });
    expect(state["facts"]).toEqual({
      difficulty: "high",
      files: null,
      fixRound: null,
      persona: null,
      risky: true,
      priority: null,
    });
  });

  test("no brief is sent as null", () => {
    const { state } = toQuestions("session", session);
    expect(state["work"]).toBeNull();
    expect(state["facts"]).toEqual({
      difficulty: null,
      files: null,
      fixRound: null,
      persona: null,
      risky: null,
      priority: null,
    });
  });

  test("files are capped", () => {
    const files = Array.from({ length: 80 }, (_, i) => `f${i}.ts`);
    const { state } = toQuestions("session", { ...session, facts: { files } });
    expect(defined(recordOf(state["facts"])["files"])).toEqual(files.slice(0, 50));
  });

  test.each([
    [1, "first attempt"],
    [2, "retry after one failure"],
    [3, "retry after several failures"],
    [4, "retry after several failures"],
  ])("Words by round: %p is sent as %p", (fixRound, words) => {
    const { state } = toQuestions("session", { ...session, facts: { fixRound } });
    expect(recordOf(state["facts"])["fixRound"]).toBe(words);
  });

  test("target mix is not sent, risk signals are", () => {
    const { state } = toQuestions("session", session);
    expect("targetMix" in state).toBe(false);
    expect(state["riskSignals"]).toEqual([MEANT]);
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
      riskSignals: [MEANT],
    });
    const listed = state["candidates"];
    expect(Array.isArray(listed) ? listed[0] : undefined).toEqual({
      id: "agent-a/m-a",
      tier: "broad",
      scores: { backend: 0.8 },
      costPerMTokens: 3,
      scoresSource: null,
      fit: 0.8,
      efforts: null,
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

  test("effort request asks the rubric Score question", () => {
    const w = toQuestions("effort", effort);
    const s = toQuestions("session", { ...session, offeredEfforts: effort.offeredEfforts });
    expect(w.questions["effort"]?.type).toBe("score");
    expect(w.questions["effort"]).toEqual(s.questions["effort"]);
    expect(w.questions["effort"]?.instructions).toEqual(SESSION_RUBRIC.effortInstruction);
  });

  test("effort state carries brief and profile, no target mix or current effort", () => {
    const brief = { kind: "change-main" as const, name: "n" };
    const w = toQuestions("effort", {
      ...withContext(effort, ["migration"]),
      role: "main",
      phaseKind: "build",
      brief,
      facts: { difficulty: "high" },
      timeline: {
        events: [{ at: new Date("2026-06-01T09:00:00Z"), type: "review", round: 1, findings: 2 }],
        truncated: true,
      },
    });
    expect(Object.keys(w.state).toSorted()).toEqual(
      ["facts", "riskSignals", "timeline", "triggers", "work", "workProfile"].toSorted(),
    );
    expect(w.state["workProfile"]).toEqual({ role: "main", phaseKind: "build" });
    expect(w.state["work"]).toEqual(brief);
    expect(recordOf(w.state["facts"])["difficulty"]).toBe("high");
    expect(w.state["timeline"]).toEqual({
      events: [{ at: "2026-06-01T09:00:00.000Z", type: "review", round: 1, findings: 2 }],
      truncated: true,
    });
  });

  test("turn events reach the entry", () => {
    const completed = {
      type: "turn" as const,
      state: "completed" as const,
      toolCalls: 14,
      failedToolCalls: 9,
    };
    const decided = { type: "decided" as const, creation: true as const, level: "medium" as const };
    const attempt = { type: "attempt" as const, round: 1, outcome: "red" as const };
    const w = toQuestions("effort", {
      ...effort,
      timeline: {
        events: [
          { at: new Date("2026-06-01T09:00:00Z"), ...decided },
          { at: new Date("2026-06-01T09:05:00Z"), ...attempt },
          { at: new Date("2026-06-01T09:10:00Z"), ...completed },
        ],
        truncated: false,
      },
    });
    expect(w.state["timeline"]).toStrictEqual({
      events: [
        { at: "2026-06-01T09:00:00.000Z", ...decided },
        { at: "2026-06-01T09:05:00.000Z", ...attempt },
        { at: "2026-06-01T09:10:00.000Z", ...completed },
      ],
      truncated: false,
    });
  });

  test("absent parts are null, empty timeline", () => {
    const w = toQuestions("effort", effort);
    expect(w.state["workProfile"]).toBeNull();
    expect(w.state["work"]).toBeNull();
    expect(w.state["facts"]).toBeNull();
    expect(w.state["timeline"]).toEqual({ events: [], truncated: false });
    expect(w.state["triggers"]).toEqual([]);
  });

  test("session state holds an empty timeline and no triggers", () => {
    const { state } = toQuestions("session", {
      ...session,
      context: encodeDeciderContext({
        targetMix: MODE_TARGETS.standard,
        riskSignals: [],
        reviewerIndependence: false,
        triggers: [{ kind: "chat", text: "x" }],
      }),
    });
    expect(state["timeline"]).toEqual({ events: [], truncated: false });
    expect(state["triggers"]).toEqual([]);
  });

  test("one offerable level sends no effort question", () => {
    const w = toQuestions("effort", { ...effort, offeredEfforts: ["high"] });
    expect(w.questions["effort"]).toBeUndefined();
  });

  test("independence setting is sent as context", () => {
    const withFlag = (reviewerIndependence: boolean) =>
      toQuestions("session", {
        ...session,
        context: encodeDeciderContext({
          targetMix: MODE_TARGETS.standard,
          riskSignals: ["migration"],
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
    const w = toQuestions("effort", { ...effort, offeredEfforts: ["low", "high", "max"] });
    expect(levels(w.questions["effort"])).toEqual([
      SESSION_RUBRIC.efforts.low,
      SESSION_RUBRIC.efforts.high,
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
      effort: score(["low", "high"], [0.2, 0.8]),
    });
    expect(r.ok && r.value.model).toBe(defined(session.candidates[1]).model);
    expect(r.ok && r.value.effort).toBe("high");
  });

  test("probabilities are read from the answer", () => {
    const ids = ["agent-a/m-a", "agent-b/m-b"];
    const r = fromAnswers("session", session, {
      tier: score(["basic", "broad", "deep"], [0.2, 0.5, 0.3]),
      model: {
        ...pick("agent-b/m-b", ids),
        probabilities: { "agent-a/m-a": 0.2, "agent-b/m-b": 0.7 },
      },
      effort: score(["low", "high"], [0.4, 0.6]),
    });
    expect(r.ok && r.value.tier).toBe("broad");
    expect(r.ok && r.value.tierProbabilities).toEqual({ basic: 0.2, broad: 0.5, deep: 0.3 });
    expect(r.ok && r.value.modelProbabilities).toEqual([0.2, 0.7]);
    expect(r.ok && r.value.effortProbabilities).toEqual({ low: 0.4, high: 0.6 });
  });

  describe("risk answers", () => {
    const base = () => ({
      model: pick("agent-a/m-a", ["agent-a/m-a", "agent-b/m-b"]),
      effort: score(["low", "high"], [0.2, 0.8]),
    });
    const noulOf = (noul: number) => ({ type: "noul", noul });

    test("are read into riskProbabilities", () => {
      const r = fromAnswers("session", session, {
        ...base(),
        "risk:irreversible": noulOf(0.8),
        "risk:security": noulOf(0.1),
      });
      expect(r.ok && r.value.riskProbabilities).toEqual({ irreversible: 0.8, security: 0.1 });
    });

    test("absent answers are accepted with no probability", () => {
      const r = fromAnswers("session", session, base());
      expect(r.ok && r.value.riskProbabilities).toBeUndefined();
    });

    test("out of range is invalid", () => {
      expect(fromAnswers("session", session, { ...base(), "risk:security": noulOf(1.4) }).ok).toBe(
        false,
      );
    });

    test("a choice answer is invalid", () => {
      const r = fromAnswers("session", session, {
        ...base(),
        "risk:security": pick("x", ["x"]),
      });
      expect(r.ok).toBe(false);
    });

    const effortBase = () => ({ effort: score(effort.offeredEfforts, [0.1, 0.2, 0.6, 0.1]) });

    test("Risk answers of an effort decision are read", () => {
      const r = fromAnswers("effort", effort, {
        ...effortBase(),
        "risk:irreversible": noulOf(0.2),
        "risk:security": noulOf(0.9),
      });
      expect(r.ok && r.value.riskProbabilities).toEqual({ irreversible: 0.2, security: 0.9 });
    });

    test("an effort answer without risk answers holds no probability", () => {
      const r = fromAnswers("effort", effort, effortBase());
      expect(r.ok).toBe(true);
      expect(r.ok && "riskProbabilities" in r.value).toBe(false);
    });

    test("an invalid risk answer makes the effort answer invalid", () => {
      for (const bad of [noulOf(1.4), pick("x", ["x"])]) {
        const answers = { ...effortBase(), "risk:security": bad };
        expect(fromAnswers("effort", effort, answers).ok).toBe(false);
      }
    });
  });

  describe("session score answers", () => {
    const three: SessionDecisionRequest = { ...session, offeredEfforts: ["low", "high", "xhigh"] };
    const model = { type: "choice", choice: "agent-a/m-a" };
    const run = (effortAnswer: unknown, extra: Record<string, unknown> = {}, r = three) =>
      fromAnswers("session", r, { model, effort: effortAnswer, ...extra });

    test("level indices map back to efforts", () => {
      const r = run({
        type: "score",
        score: 1.2,
        probabilities: { "0": 0.1, "1": 0.6, "2": 0.3 },
      });
      expect(r.ok && r.value.effort).toBe("high");
      expect(r.ok && r.value.effortProbabilities).toEqual({ low: 0.1, high: 0.6, xhigh: 0.3 });
    });

    test("a tie goes to the first level", () => {
      const r = run(score(["a", "b", "c"], [0.4, 0.4, 0.2]));
      expect(r.ok && r.value.effort).toBe("low");
    });

    test("the api score value never changes the result", () => {
      const p = { "0": 0.1, "1": 0.6, "2": 0.3 };
      const a = run({ type: "score", score: 0, probabilities: p });
      const b = run({ type: "score", score: 2, probabilities: p });
      expect(a).toEqual(b);
    });

    test.each([
      ["missing index", { "0": 0.5, "1": 0.5 }],
      ["extra index", { "0": 0.1, "1": 0.1, "2": 0.1, "3": 0.1 }],
      ["out of range", { "0": 0.1, "1": 2, "2": 0.1 }],
      ["not an index", { low: 0.1, high: 0.6, xhigh: 0.3 }],
    ])("%s is invalid", (_n, probabilities) => {
      const r = run({ type: "score", score: 1, probabilities });
      expect(!r.ok && r.error.code).toBe("invalid-answer");
    });

    test("score without probabilities is invalid", () => {
      const r = run({ type: "score", score: 1 });
      expect(!r.ok && r.error.code).toBe("invalid-answer");
    });

    test("a choice answer to a score question is invalid", () => {
      expect(run(pick("high", ["low", "high", "xhigh"])).ok).toBe(false);
      const r = run(score(["a", "b", "c"], [0.1, 0.6, 0.3]), {
        tier: pick("broad", ["basic", "broad", "deep"]),
      });
      expect(r.ok).toBe(false);
    });

    test("absent tier answer is accepted", () => {
      const r = run(score(["a", "b", "c"], [0.1, 0.6, 0.3]));
      expect(r.ok && r.value.tier).toBeUndefined();
    });

    test("absent tier answer is accepted when no tier is offered", () => {
      const none = { ...three, offeredTiers: [] };
      const r = run(score(["a", "b", "c"], [0.1, 0.6, 0.3]), {}, none);
      expect(r.ok && r.value.tier).toBeUndefined();
    });

    test("an unsolicited tier answer is ignored when no tier is offered", () => {
      const none = { ...three, offeredTiers: [] };
      const r = run(score(["a", "b", "c"], [0.1, 0.6, 0.3]), { tier: score(["a"], [1]) }, none);
      expect(r.ok && r.value.tier).toBeUndefined();
      expect(r.ok && r.value.tierProbabilities).toBeUndefined();
    });

    test("no offered effort stays invalid", () => {
      const none = { ...session, offeredEfforts: [] };
      const r = fromAnswers("session", none, { model });
      expect(!r.ok && r.error.code).toBe("invalid-answer");
    });

    test("single offered effort is not asked and answers itself", () => {
      const one = { ...session, offeredEfforts: ["high" as const] };
      const r = fromAnswers("session", one, { model });
      expect(r.ok && r.value.effort).toBe("high");
      expect(r.ok && r.value.effortProbabilities).toEqual({ high: 1 });
    });

    test("single offered tier is filled with probability 1", () => {
      const one = { ...session, offeredTiers: ["deep" as const] };
      const r = fromAnswers("session", one, { model, effort: score(["a", "b"], [0.5, 0.5]) });
      expect(r.ok && r.value.tier).toBe("deep");
      expect(r.ok && r.value.tierProbabilities).toEqual({ deep: 1 });
    });
  });

  test("effort answer read by level index", () => {
    const r = fromAnswers("effort", effort, {
      effort: score(effort.offeredEfforts, [0.1, 0.2, 0.6, 0.1]),
    });
    expect(r.ok && r.value.effort).toBe("high");
    expect(r.ok && r.value.probabilities).toEqual({ low: 0.1, medium: 0.2, high: 0.6, xhigh: 0.1 });
  });

  test("effort answer without probabilities is invalid", () => {
    const r = fromAnswers("effort", effort, { effort: { type: "choice", choice: "high" } });
    expect(!r.ok && r.error.code).toBe("invalid-answer");
    const s = fromAnswers("effort", effort, { effort: { type: "score", score: 2 } });
    expect(!s.ok && s.error.code).toBe("invalid-answer");
  });

  test("session and build-mode answers without probabilities are ok", () => {
    const s = fromAnswers("session", session, {
      model: { type: "choice", choice: "agent-a/m-a" },
      effort: score(["low", "high"], [0.9, 0.1]),
    });
    expect(s.ok).toBe(true);
    const b = fromAnswers("build-mode", buildMode, {
      buildMode: { type: "choice", choice: "inline" },
    });
    expect(b.ok).toBe(true);
  });

  test("choice outside the options is invalid-answer", () => {
    const r = fromAnswers("build-mode", buildMode, {
      buildMode: pick("max", ["inline", "subagent"]),
    });
    expect(!r.ok && r.error.code).toBe("invalid-answer");
  });

  test.each([
    ["wrong keys", score(["a"], [1])],
    ["out of range", score(["a", "b", "c", "d"], [2, 0, 0, 0])],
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

const modelOf = (r: SessionDecisionRequest): ModelQuestion =>
  toQuestions("session", r).questions["model"] as ModelQuestion;
const candidatesOf = (r: SessionDecisionRequest) =>
  toQuestions("session", r).state["candidates"] as Record<string, unknown>[];

describe("session model question facts", () => {
  test("Candidate facts are sent", () => {
    const r: SessionDecisionRequest = {
      ...session,
      needs: [
        { tag: "backend", weight: "core" },
        { tag: "speed", weight: "useful" },
      ],
      candidates: [
        {
          model: A,
          tier: "broad",
          scores: { backend: 0.9, speed: 0.3 },
          scoresSource: "user",
          costPerMTokens: 6,
          efforts: ["low", "high", "xhigh", "max"],
        },
        { model: B, tier: "deep", scores: {}, efforts: ["max"] },
      ],
    };
    const [a, b] = candidatesOf(r);
    expect(a).toMatchObject({
      scoresSource: "user",
      costPerMTokens: 6,
      fit: 0.7,
      efforts: ["low", "high", "xhigh"],
    });
    expect(b?.["efforts"]).toEqual([]);
  });

  test("Unknown facts are sent as null", () => {
    const [a] = candidatesOf({ ...session, needs: [] });
    expect(a).toMatchObject({ scoresSource: null, efforts: null, fit: 0 });
  });

  test("Candidates pass through unchanged", () => {
    const C = { agentId: idOf("agent", "agent-c"), modelId: "m-c" };
    const r: SessionDecisionRequest = {
      ...session,
      candidates: [
        { model: A, tier: "broad", scores: { backend: 0.8 }, costPerMTokens: 3 },
        { model: B, tier: "deep", scores: { backend: 0.9 }, scoresSource: "user" },
        { model: C, tier: "basic", scores: {}, efforts: ["low", "high"] },
      ],
    };
    expect(candidatesOf(r)).toEqual([
      {
        id: "agent-a/m-a",
        tier: "broad",
        scores: { backend: 0.8 },
        costPerMTokens: 3,
        scoresSource: null,
        fit: 0.8,
        efforts: null,
      },
      {
        id: "agent-b/m-b",
        tier: "deep",
        scores: { backend: 0.9 },
        scoresSource: "user",
        fit: 0.9,
        efforts: null,
      },
      {
        id: "agent-c/m-c",
        tier: "basic",
        scores: {},
        scoresSource: null,
        fit: 0,
        efforts: ["low", "high"],
      },
    ]);
  });

  test("Fit does not reorder the candidates", () => {
    const r: SessionDecisionRequest = {
      ...session,
      candidates: [
        { model: A, tier: "broad", scores: { backend: 0.4 } },
        { model: B, tier: "broad", scores: { backend: 0.9 } },
      ],
    };
    expect(candidatesOf(r).map((c) => c["id"])).toEqual(["agent-a/m-a", "agent-b/m-b"]);
    expect(Object.keys(modelOf(r).criteria)).toEqual(["agent-a/m-a", "agent-b/m-b"]);
  });

  test("Tag meanings are sent", () => {
    expect(toQuestions("session", session).state["tags"]).toEqual(SESSION_RUBRIC.tags);
  });

  test("Model question is structured", () => {
    expect(modelOf(session).instructions).toEqual({
      ...SESSION_RUBRIC.modelInstruction,
      policy: SESSION_RUBRIC.modePolicies.standard,
    });
  });

  test.each(["budget", "standard", "premium"] as const)("Policy follows the mode %s", (mode) => {
    expect(modelOf({ ...session, mode }).instructions.policy).toBe(
      SESSION_RUBRIC.modePolicies[mode],
    );
  });

  test("Option describes the candidate", () => {
    const r: SessionDecisionRequest = {
      ...session,
      needs: [
        { tag: "data", weight: "core" },
        { tag: "frontend", weight: "core" },
      ],
      candidates: [
        {
          model: A,
          tier: "broad",
          costPerMTokens: 6,
          scores: { data: 0.98, backend: 0.8, testing: 0.8, frontend: 0.5, speed: 1 },
        },
        { model: B, tier: "deep", scores: {} },
      ],
    };
    const { criteria } = modelOf(r);
    expect(criteria["agent-a/m-a"]).toEqual({
      tier: "broad",
      costPerMTokens: 6,
      fit: 0.74,
      strongest: ["data", "backend", "testing"],
    });
    expect(criteria["agent-b/m-b"]).toEqual({
      tier: "deep",
      costPerMTokens: null,
      fit: 0,
      strongest: [],
    });
  });

  test("Unknown cost", () => {
    const { state } = toQuestions("session", session);
    const second = (state["candidates"] as Record<string, unknown>[])[1];
    expect(second !== undefined && "costPerMTokens" in second).toBe(false);
    expect(modelOf(session).criteria["agent-b/m-b"]?.costPerMTokens).toBeNull();
  });
});
