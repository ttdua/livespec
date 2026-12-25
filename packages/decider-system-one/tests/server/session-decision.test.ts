import { describe, expect, test } from "bun:test";
import {
  domainError,
  err,
  isRecord,
  type ModelCandidate,
  type WorkBrief,
} from "@livespec/contracts";
import { decodeDeciderContext } from "../../src/domain/context.ts";
import { RUBRIC_VERSION } from "../../src/domain/rubric.ts";
import { memoryDeciderStore } from "../fakes/memory-store.ts";
import type { DeciderStore } from "../../src/server/ports.ts";
import {
  buildKit,
  candidates,
  CHANGE,
  context,
  ref,
  rulesSession,
  sessionRequest,
} from "../testing/service-kit.ts";

const [m1, m2, m3] = candidates as readonly [ModelCandidate, ModelCandidate, ModelCandidate];
const EFFORT_P = { low: 0.1, medium: 0.2, high: 0.5, xhigh: 0.2 };
const BROAD_P = { basic: 0.05, broad: 0.6, deep: 0.35 };
const DEEP_P = { basic: 0, broad: 0.1, deep: 0.9 };
const answer = (over: Record<string, unknown> = {}) => ({
  model: ref("m3"),
  effort: "high",
  reason: "fits",
  tierProbabilities: BROAD_P,
  modelProbabilities: [0.1, 0.2, 0.7],
  effortProbabilities: EFFORT_P,
  ...over,
});
const noRules = () => err(domainError("no-candidate", "no candidate"));
const frontierOnly: ModelCandidate = { ...m1, model: ref("m6"), tier: "frontier" };
const frontierRequest = () => sessionRequest({ candidates: [frontierOnly] });
const frontierAnswer = () => answer({ model: ref("m6"), modelProbabilities: [1] });

describe("session decision from probabilities", () => {
  test("a tier, model and effort answer is final and its record keeps the tuning data", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    k.decider("A").answerNext("session", answer());
    const r = await k.list.decideSession(sessionRequest(), context(), () => rulesSession());
    expect(
      r.ok && [r.value.entry, r.value.source, r.value.value.model, r.value.value.effort],
    ).toEqual(["A", "decider", ref("m3"), "high"]);
    expect(r.ok && [r.value.value.tier, r.value.value.requestedTier, r.value.value.rule]).toEqual([
      "broad",
      "broad",
      "cut",
    ]);
    const [rec] = await k.store.listDecisions(CHANGE);
    expect(rec?.entry).toBe("A");
    expect(rec?.answeredBy).toBeUndefined();
    expect(rec?.tier).toMatchObject({
      offeredTiers: ["basic", "broad", "deep"],
      tierProbabilities: BROAD_P,
      tierScore: 1.3,
      cutPoints: { mode: "standard", broadMax: 1.636 },
      requested: "broad",
      used: "broad",
      rule: "cut",
      modelProbabilities: [0.1, 0.2, 0.7],
    });
    expect(rec?.effort).toMatchObject({
      probabilities: EFFORT_P,
      score: 1.8,
      level: "high",
      noop: false,
    });
    expect(rec?.effort?.params).toMatchObject({ highMax: 1.83 });
  });

  test("an answer whose top model probability is the implementer's model stays final with independence on", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    const second = { ...m3, model: ref("m5") };
    const req = sessionRequest({
      role: "reviewer",
      implementerModel: ref("m3"),
      candidates: [m3, second],
    });
    k.decider("A").answerNext(
      "session",
      answer({ model: ref("m3"), modelProbabilities: [0.9, 0.1], tierProbabilities: BROAD_P }),
    );
    let calls = 0;
    const r = await k.list.decideSession(req, context({ reviewerIndependence: true }), () => {
      calls++;
      return rulesSession();
    });
    expect(calls).toBe(0);
    expect(r.ok && [r.value.value.model, r.value.source]).toEqual([ref("m3"), "decider"]);
    const sent = k.decider("A").requests[0];
    if (!isRecord(sent)) throw new Error("no request recorded");
    expect(decodeDeciderContext(String(sent["context"])).reviewerIndependence).toBe(true);
  });

  test("the model is the highest probability inside the tier", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    const req = sessionRequest({
      candidates: [m1, { ...m1, model: ref("m4") }, m2, m3],
    });
    k.decider("A").answerNext(
      "session",
      answer({
        model: ref("m3"),
        tierProbabilities: DEEP_P,
        modelProbabilities: [0.2, 0.5, 0.1, 0.9],
      }),
    );
    const r = await k.list.decideSession(req, context(), () => rulesSession());
    expect(r.ok && [r.value.value.model, r.value.value.tier]).toEqual([ref("m4"), "deep"]);
  });

  test("an event without a tier move carries no tier and logs no warning", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    k.decider("A").answerNext("session", answer());
    await k.list.decideSession(sessionRequest(), context(), () => rulesSession());
    expect(k.bus.published[0]?.payload).toEqual({
      decision: "session",
      entry: "A",
      failedEntries: [],
    });
    expect(k.logger.lines.filter((l) => l.level === "warn")).toEqual([]);
  });

  test("stored cut points decide the tier", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    await k.store.saveTierParameters({
      mode: "standard",
      basicMax: 1.045,
      broadMax: 1.2,
      frontierMin: 2.055,
    });
    k.decider("A").answerNext("session", answer({ model: ref("m1") }));
    const r = await k.list.decideSession(sessionRequest(), context(), () => rulesSession());
    expect(r.ok && [r.value.value.tier, r.value.value.model]).toEqual(["deep", ref("m1")]);
  });

  test("an unoffered tier is invalid and the next entry is asked", async () => {
    const k = await buildKit({ entryIds: ["A", "B"] });
    k.decider("A").answerNext("session", answer({ tier: "frontier" }));
    k.decider("B").answerNext("session", answer());
    const r = await k.list.decideSession(sessionRequest(), context(), () => rulesSession());
    expect(r.ok && [r.value.entry, r.value.failedEntries]).toEqual(["B", ["A"]]);
  });
});

describe("empty requested tier", () => {
  test("only frontier calls the rules once and records answeredBy", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    k.decider("A").answerNext("session", frontierAnswer());
    let calls = 0;
    const r = await k.list.decideSession(frontierRequest(), context(), () => {
      calls++;
      return rulesSession({ model: ref("m1"), tier: "deep", requestedTier: "deep", rule: "cut" });
    });
    expect(calls).toBe(1);
    expect(r.ok && [r.value.entry, r.value.source, r.value.value.model]).toEqual([
      "rules",
      "rules",
      ref("m1"),
    ]);
    const [rec] = await k.store.listDecisions(CHANGE);
    expect(rec?.entry).toBe("rules");
    expect(rec?.answeredBy).toBe("A");
    expect(rec?.tier).toMatchObject({ requested: "broad", used: "deep", tierScore: 1.3 });
    expect(rec?.effort).toMatchObject({ probabilities: EFFORT_P, level: "low" });
  });

  test("a rules tier different from the requested tier is visible", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    k.decider("A").answerNext("session", frontierAnswer());
    await k.list.decideSession(frontierRequest(), context(), () =>
      rulesSession({ model: ref("m6"), tier: "frontier", rule: "frontier" }),
    );
    expect(k.bus.published[0]?.payload).toMatchObject({
      tier: { requested: "broad", used: "frontier" },
    });
    expect(k.logger.lines.find((l) => l.level === "warn")?.fields).toMatchObject({
      requested: "broad",
      used: "frontier",
    });
  });

  test("tier down on moves to the nearest lower tier", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    const req = sessionRequest({ candidates: [m2, m3, { ...m3, model: ref("m5") }] });
    k.decider("A").answerNext(
      "session",
      answer({
        model: ref("m3"),
        tierProbabilities: DEEP_P,
        modelProbabilities: [0.9, 0.2, 0.6],
      }),
    );
    let calls = 0;
    const r = await k.list.decideSession(req, context({ emptyTier: "down" }), () => {
      calls++;
      return rulesSession();
    });
    expect(calls).toBe(0);
    expect(r.ok && [r.value.value.model, r.value.value.tier, r.value.value.requestedTier]).toEqual([
      ref("m5"),
      "broad",
      "deep",
    ]);
    expect(r.ok && r.value.value.rule).toBe("tier-down");
    expect(k.bus.published[0]?.payload).toMatchObject({
      tier: { requested: "deep", used: "broad" },
    });
    expect(k.logger.lines.some((l) => l.level === "warn" && l.msg === "tier moved")).toBe(true);
  });

  test("an upward move logs a warning and is published", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    k.decider("A").answerNext(
      "session",
      answer({
        model: ref("m3"),
        tierProbabilities: { basic: 0.9, broad: 0.1, deep: 0 },
        modelProbabilities: [0.1, 0.9],
      }),
    );
    const r = await k.list.decideSession(
      sessionRequest({ candidates: [m3, m1] }),
      context(),
      noRules,
    );
    expect(r.ok && [r.value.value.tier, r.value.value.rule]).toEqual(["broad", "tier-up"]);
    expect(k.bus.published[0]?.payload).toMatchObject({
      tier: { requested: "basic", used: "broad" },
    });
    expect(k.logger.lines.some((l) => l.level === "warn" && l.msg === "tier moved")).toBe(true);
  });

  test("a move up by the rules is recorded and visible", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    k.decider("A").stallNext("session");
    await k.list.decideSession(sessionRequest(), context(), () =>
      rulesSession({ requestedTier: "basic", tier: "broad", rule: "tier-up" }),
    );
    const [rec] = await k.store.listDecisions(CHANGE);
    expect(rec?.tier).toMatchObject({ requested: "basic", used: "broad", rule: "tier-up" });
    expect(k.bus.published[0]?.payload).toMatchObject({
      tier: { requested: "basic", used: "broad" },
    });
    expect(k.logger.lines.some((l) => l.level === "warn" && l.msg === "tier moved")).toBe(true);
  });
});

describe("busy used tier", () => {
  const basicAnswer = (over: Record<string, unknown> = {}) =>
    answer({
      model: ref("m3"),
      tierProbabilities: { basic: 0.9, broad: 0.1, deep: 0 },
      modelProbabilities: [1],
      ...over,
    });

  test.each([
    ["with model probabilities", {}],
    ["without model probabilities", { modelProbabilities: undefined }],
  ])("records one decision and calls no rules %s", async (_name, over) => {
    const k = await buildKit({ entryIds: ["A", "B"] });
    k.decider("A").answerNext("session", basicAnswer(over));
    let calls = 0;
    const r = await k.list.decideSession(
      sessionRequest({ candidates: [m3] }),
      context({ busyTiers: ["basic"] }),
      () => {
        calls++;
        return rulesSession();
      },
    );
    expect(!r.ok && r.error.code).toBe("no-candidate");
    expect(calls).toBe(0);
    expect(k.decider("B").requests).toHaveLength(0);
    const recs = await k.store.listDecisions(CHANGE);
    expect(recs).toHaveLength(1);
    expect(recs[0]).toMatchObject({ entry: "rules", answeredBy: "A", answer: null });
    expect(recs[0]?.tier?.requested).toBe("basic");
    expect(recs[0]?.tier?.used).toBeUndefined();
  });
});

describe("no candidate", () => {
  test("empty tier with no rules candidate records one decision and errors", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    k.decider("A").answerNext("session", frontierAnswer());
    const r = await k.list.decideSession(frontierRequest(), context(), noRules);
    expect(!r.ok && r.error.code).toBe("no-candidate");
    const recs = await k.store.listDecisions(CHANGE);
    expect(recs).toHaveLength(1);
    expect(recs[0]?.entry).toBe("rules");
    expect(recs[0]?.answeredBy).toBe("A");
    expect(recs[0]?.tier).toMatchObject({ requested: "broad", tierScore: 1.3 });
    expect(recs[0]?.tier?.used).toBeUndefined();
    expect(recs[0]?.tier?.cutPoints).toMatchObject({ broadMax: 1.636 });
    expect(k.bus.published).toHaveLength(1);
    expect(k.bus.published[0]?.payload).toMatchObject({ entry: "rules" });
  });

  test("every entry failed and no rules candidate", async () => {
    const k = await buildKit({ entryIds: ["A", "B"] });
    k.decider("A").stallNext("session");
    k.decider("B").stallNext("session");
    const r = await k.list.decideSession(sessionRequest(), context(), noRules);
    expect(!r.ok && r.error.code).toBe("no-candidate");
    const recs = await k.store.listDecisions(CHANGE);
    expect(recs).toHaveLength(1);
    expect(recs[0]?.entry).toBe("rules");
    expect(recs[0]?.failedEntries).toEqual(["A", "B"]);
    expect(recs[0]?.answeredBy).toBeUndefined();
  });
});

describe("session decision with unreadable parameters", () => {
  test("a store that throws on the tier parameters returns store-failed and logs", async () => {
    const base = memoryDeciderStore();
    const store: DeciderStore = {
      ...base,
      getTierParameters: async () => {
        throw new Error("corrupt tier parameters standard: secret-row");
      },
    };
    const k = await buildKit({ store, entryIds: ["A"] });
    const r = await k.list.decideSession(sessionRequest(), context(), () => rulesSession());
    expect(!r.ok && r.error.code).toBe("store-failed");
    const line = k.logger.lines.find((l) => l.level === "warn");
    expect(line?.msg).toBe("decider parameters unreadable");
    expect(JSON.stringify(line)).not.toContain("secret-row");
  });
});

describe("rubric version and brief length in the record", () => {
  const summary = "SECRET-SUMMARY-".repeat(40);
  const brief = (): WorkBrief => ({ kind: "change-main", summary });

  test("Record keeps the rubric version and brief length", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    k.decider("A").answerNext("session", answer());
    const b = brief();
    await k.list.decideSession(sessionRequest({ brief: b }), context(), () => rulesSession());
    const [rec] = await k.store.listDecisions(CHANGE);
    expect(rec?.rubricVersion).toBe(RUBRIC_VERSION);
    expect(rec?.briefChars).toBe(JSON.stringify(b).length);
    expect(JSON.stringify(rec)).not.toContain("SECRET-SUMMARY");
  });

  test("Record without a brief", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    k.decider("A").answerNext("session", answer());
    await k.list.decideSession(sessionRequest(), context(), () => rulesSession());
    const [rec] = await k.store.listDecisions(CHANGE);
    expect(rec?.briefChars).toBe(0);
  });

  test("Rules decision keeps the rubric version", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    k.decider("A").stallNext("session");
    await k.list.decideSession(sessionRequest({ brief: brief() }), context(), () => rulesSession());
    const [rec] = await k.store.listDecisions(CHANGE);
    expect(rec?.entry).toBe("rules");
    expect(rec?.rubricVersion).toBe(RUBRIC_VERSION);
    expect(rec?.briefChars).toBe(JSON.stringify(brief()).length);
  });
});

describe("risk floor on session decisions", () => {
  const LOW_P = { low: 0.9, medium: 0.1, high: 0, xhigh: 0 };
  const signal = () => context({ riskSignals: ["migration"] });
  const noRulesCall = () => {
    throw new Error("the rules must not be called");
  };

  test("Risk floor is not a rule", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    k.decider("A").answerNext("session", answer({ effort: "low", effortProbabilities: undefined }));
    const r = await k.list.decideSession(sessionRequest(), signal(), noRulesCall);
    expect(r.ok && [r.value.source, r.value.value.effort]).toEqual(["decider", "high"]);
  });

  test("Record keeps the risk data", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    k.decider("A").answerNext(
      "session",
      answer({
        effortProbabilities: { low: 0.1, medium: 0.9, high: 0, xhigh: 0 },
        riskProbabilities: { irreversible: 0.4, security: 0.1 },
      }),
    );
    await k.list.decideSession(sessionRequest(), signal(), () => rulesSession());
    const [rec] = await k.store.listDecisions(CHANGE);
    expect(rec?.effort?.level).toBe("high");
    expect(rec?.effort?.score).toBe(0.9);
    expect(rec?.effort?.risk).toEqual({
      signals: ["migration"],
      probabilities: { irreversible: 0.4, security: 0.1 },
      threshold: 0.7,
      floor: { from: "medium", cause: "signal" },
    });
  });

  test("Floor after the cut points", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    k.decider("A").answerNext("session", answer({ effortProbabilities: LOW_P, effort: "high" }));
    const r = await k.list.decideSession(sessionRequest(), signal(), () => rulesSession());
    expect(r.ok && r.value.value.effort).toBe("high");
    const [rec] = await k.store.listDecisions(CHANGE);
    expect(rec?.effort?.score).toBe(0.1);
    expect(rec?.effort?.risk?.floor).toEqual({ from: "low", cause: "signal" });
  });

  test("Copy fix stays low", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    k.decider("A").answerNext(
      "session",
      answer({
        effort: "low",
        effortProbabilities: LOW_P,
        riskProbabilities: { irreversible: 0.05, security: 0.05 },
      }),
    );
    const r = await k.list.decideSession(sessionRequest(), context(), () => rulesSession());
    expect(r.ok && r.value.value.effort).toBe("low");
    const [rec] = await k.store.listDecisions(CHANGE);
    expect(rec?.effort?.risk?.floor).toBeUndefined();
  });

  test("Rules after an empty tier hold no risk block", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    k.decider("A").answerNext("session", frontierAnswer());
    await k.list.decideSession(frontierRequest(), signal(), () => rulesSession());
    const [rec] = await k.store.listDecisions(CHANGE);
    expect(rec?.entry).toBe("rules");
    expect(rec?.answeredBy).toBe("A");
    expect(rec?.effort).toBeDefined();
    expect(rec?.effort).not.toHaveProperty("risk");
  });

  test("Risk answer out of range is invalid", async () => {
    const k = await buildKit({ entryIds: ["A", "B"] });
    k.decider("A").answerNext("session", answer({ riskProbabilities: { security: 1.4 } }));
    k.decider("B").answerNext("session", answer());
    const r = await k.list.decideSession(sessionRequest(), context(), () => rulesSession());
    expect(r.ok && [r.value.entry, r.value.failedEntries]).toEqual(["B", ["A"]]);
  });
});
