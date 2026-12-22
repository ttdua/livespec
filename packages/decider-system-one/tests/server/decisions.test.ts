import { describe, expect, test } from "bun:test";
import { MODE_TARGETS } from "@livespec/decider";
import {
  CAPABILITY_TAGS,
  OPERATING_TRAITS,
  isRecord,
  type BuildModeDecision,
} from "@livespec/contracts";
import { decodeDeciderContext } from "../../src/domain/context.ts";
import {
  buildKit,
  CHANGE,
  buildModeRequest,
  candidates,
  context,
  scoringRequest,
  rulesSession,
  sessionAnswer,
  sessionRequest,
  ref,
  SESSION,
} from "../testing/service-kit.ts";

const rulesBuild: BuildModeDecision = { buildMode: "inline", reason: "rules" };
const scoringAnswer = {
  tier: "deep",
  scores: Object.fromEntries([...CAPABILITY_TAGS, ...OPERATING_TRAITS].map((k) => [k, 0.5])),
  reason: "ok",
};

function spyRules<T>(value: T) {
  const calls = { n: 0 };
  return {
    calls,
    rules: () => {
      calls.n++;
      return value;
    },
  };
}

describe("request context", () => {
  test("candidates pass through unchanged and in order", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    k.decider("A").answerNext("session", sessionAnswer);
    await k.list.decideSession(sessionRequest(), context(), () => rulesSession());
    const sent = k.decider("A").requests[0];
    expect(isRecord(sent) ? sent["candidates"] : undefined).toEqual(candidates);
  });

  test("offered efforts end at xhigh and context carries the target mix and risk", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    k.decider("A").answerNext("session", sessionAnswer);
    const ctx = context({
      supportedEfforts: ["low", "high", "xhigh", "max"],
      riskSignals: ["migration"],
    });
    await k.list.decideSession(sessionRequest({ offeredEfforts: ["max"] }), ctx, () =>
      rulesSession(),
    );
    const sent = k.decider("A").requests[0];
    if (!isRecord(sent)) throw new Error("no request recorded");
    expect(sent["offeredEfforts"]).toEqual(["low", "high", "xhigh"]);
    expect(decodeDeciderContext(String(sent["context"]))).toEqual({
      targetMix: MODE_TARGETS["standard"],
      riskSignals: ["migration"],
      reviewerIndependence: false,
      triggers: [],
    });
  });

  test("reviewerIndependence reaches the request context", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    k.decider("A").answerNext("session", sessionAnswer);
    await k.list.decideSession(sessionRequest(), context({ reviewerIndependence: true }), () =>
      rulesSession(),
    );
    const sent = k.decider("A").requests[0];
    if (!isRecord(sent)) throw new Error("no request recorded");
    expect(decodeDeciderContext(String(sent["context"])).reviewerIndependence).toBe(true);
  });
});

describe("session walk", () => {
  test("timeout falls through; rules thunk is not called", async () => {
    const k = await buildKit({ entryIds: ["A", "B"] });
    k.decider("A").stallNext("session");
    k.decider("B").answerNext("session", sessionAnswer);
    const { calls, rules } = spyRules(rulesSession());
    const r = await k.list.decideSession(sessionRequest(), context(), rules);
    expect(r.ok && [r.value.entry, r.value.failedEntries, r.value.source]).toEqual([
      "B",
      ["A"],
      "decider",
    ]);
    expect(calls.n).toBe(0);
  });

  test("a valid answer is returned unchanged (no rule after it)", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    k.decider("A").answerNext("session", { ...sessionAnswer, model: ref("m3"), effort: "xhigh" });
    const r = await k.list.decideSession(sessionRequest(), context(), () => rulesSession());
    expect(r.ok && r.value.value).toEqual({
      model: ref("m3"),
      effort: "xhigh",
      reason: "fits",
      tier: "broad",
      requestedTier: "broad",
      rule: "answered-model",
    });
  });

  test("all failing calls the thunk once with entry rules", async () => {
    const k = await buildKit({ entryIds: ["A", "B"] });
    k.decider("A").stallNext("session");
    k.decider("B").stallNext("session");
    const { calls, rules } = spyRules(rulesSession());
    const r = await k.list.decideSession(sessionRequest(), context(), rules);
    expect(calls.n).toBe(1);
    expect(r.ok && [r.value.entry, r.value.failedEntries, r.value.source, r.value.value]).toEqual([
      "rules",
      ["A", "B"],
      "rules",
      {
        model: ref("m2"),
        effort: "low",
        reason: "rules",
        tier: "basic",
        requestedTier: "basic",
        rule: "cut",
      },
    ]);
  });

  test("no enabled entry calls the thunk once with no failures", async () => {
    const k = await buildKit({ entryIds: [] });
    const { calls, rules } = spyRules(rulesSession());
    const r = await k.list.decideSession(sessionRequest(), context(), rules);
    expect(calls.n).toBe(1);
    expect(r.ok && r.value.failedEntries).toEqual([]);
  });

  test("an unoffered model is rejected and never returned", async () => {
    const k = await buildKit({ entryIds: ["A", "B"] });
    k.decider("A").answerNext("session", { ...sessionAnswer, model: ref("zzz") });
    k.decider("B").answerNext("session", sessionAnswer);
    const r = await k.list.decideSession(sessionRequest(), context(), () => rulesSession());
    expect(r.ok && [r.value.entry, r.value.failedEntries]).toEqual(["B", ["A"]]);
    const recorded = await k.store.listDecisions(CHANGE);
    expect(JSON.stringify(recorded)).not.toContain("zzz");
  });

  test("an unoffered effort is rejected", async () => {
    const k = await buildKit({ entryIds: ["A", "B"] });
    k.decider("A").answerNext("session", { ...sessionAnswer, effort: "max" });
    k.decider("B").answerNext("session", sessionAnswer);
    const r = await k.list.decideSession(sessionRequest(), context(), () => rulesSession());
    expect(r.ok && [r.value.entry, r.value.failedEntries]).toEqual(["B", ["A"]]);
  });

  test("a port that does not validate cannot leak an unoffered answer", async () => {
    const k = await buildKit({ entryIds: ["A", "B"] });
    k.decider("A").decideSession = async () => ({
      ok: true,
      value: { model: ref("zzz"), effort: "max", reason: "x" },
    });
    k.decider("B").answerNext("session", sessionAnswer);
    const r = await k.list.decideSession(sessionRequest(), context(), () => rulesSession());
    expect(r.ok && [r.value.entry, r.value.failedEntries, r.value.value.model]).toEqual([
      "B",
      ["A"],
      ref("m1"),
    ]);
    expect(JSON.stringify(await k.store.listDecisions(CHANGE))).not.toContain("zzz");
  });

  test("an adapter that throws counts as a failed entry", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    k.decider("A").decideSession = () => Promise.reject(new Error("boom"));
    const r = await k.list.decideSession(sessionRequest(), context(), () => rulesSession());
    expect(r.ok && r.value.entry).toBe("rules");
  });
});

describe("build-mode and scoring", () => {
  test("build mode answered by an entry", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    k.decider("A").answerNext("buildMode", { buildMode: "subagent", reason: "big" });
    const { calls, rules } = spyRules(rulesBuild);
    const r = await k.list.decideBuildMode(buildModeRequest, context(), rules);
    expect(r.ok && [r.value.value.buildMode, r.value.entry]).toEqual(["subagent", "A"]);
    expect(calls.n).toBe(0);
  });

  test("build mode falls back to rules", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    k.decider("A").failNext("buildMode", "unavailable");
    const { calls, rules } = spyRules(rulesBuild);
    const r = await k.list.decideBuildMode(buildModeRequest, context(), rules);
    expect(calls.n).toBe(1);
    expect(r.ok && [r.value.value, r.value.entry]).toEqual([rulesBuild, "rules"]);
  });

  test("scoring with every entry failed is unavailable and still recorded and published", async () => {
    const k = await buildKit({ entryIds: ["A", "B"] });
    k.decider("A").stallNext("scoring");
    k.decider("B").stallNext("scoring");
    const r = await k.list.scoreModel(scoringRequest, context());
    expect(!r.ok && r.error.code).toBe("unavailable");
    const [rec] = await k.store.listDecisions(CHANGE);
    expect([rec?.kind, rec?.entry, rec?.failedEntries]).toEqual(["scoring", "rules", ["A", "B"]]);
    expect(k.bus.published).toHaveLength(1);
  });

  test("scoring is returned, not applied", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    k.decider("A").answerNext("scoring", scoringAnswer);
    const r = await k.list.scoreModel(scoringRequest, context());
    expect(r.ok && [r.value.value.tier, r.value.entry]).toEqual(["deep", "A"]);
  });
});

describe("tuning fields", () => {
  test("records keep mode, role and triggers", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    k.decider("A").answerNext("session", sessionAnswer);
    await k.list.decideSession(
      sessionRequest({ role: "implementer" }),
      context({ mode: "budget" }),
      () => rulesSession(),
    );
    k.decider("A").answerNext("effort", {
      effort: "high",
      reason: "r",
      probabilities: { low: 0.1, medium: 0.2, high: 0.5, xhigh: 0.2 },
    });
    await k.list.decideEffort(
      {
        requestId: "req-e",
        sessionId: SESSION,
        currentEffort: "medium",
        offeredEfforts: ["low"],
        context: "",
      },
      context({ mode: "standard" }),
    );
    const [session, effort] = await k.store.listDecisions(CHANGE);
    expect(session).toMatchObject({ kind: "session", mode: "budget", role: "implementer" });
    expect(session?.triggers).toBeUndefined();
    expect(effort).toMatchObject({
      kind: "effort",
      mode: "standard",
      triggers: [{ kind: "phase", id: "m-1" }],
    });
    expect(effort?.role).toBeUndefined();
  });
});
