import { describe, expect, test } from "bun:test";
import { MODE_TARGETS } from "@livespec/decider";
import {
  CAPABILITY_TAGS,
  OPERATING_TRAITS,
  type BuildModeDecision,
  type SessionDecision,
} from "@livespec/contracts";
import { decodeDeciderContext } from "../domain/context.ts";
import {
  buildKit,
  buildModeRequest,
  candidates,
  context,
  scoringRequest,
  sessionAnswer,
  sessionRequest,
  ref,
} from "../testing/service-kit.ts";

const rulesSession: SessionDecision = { model: ref("m2"), effort: "low", reason: "rules" };
const rulesBuild: BuildModeDecision = { buildMode: "inline", reason: "rules" };
const scoringAnswer = {
  tier: "deep",
  scores: Object.fromEntries([...CAPABILITY_TAGS, ...OPERATING_TRAITS].map((k) => [k, 0.5])),
  reason: "ok",
};

function spyRules<T>(value: T) {
  const calls = { n: 0 };
  return { calls, rules: () => (calls.n++, value) };
}

describe("request context", () => {
  test("candidates pass through unchanged and in order", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    k.deciders["A"]!.answerNext("session", sessionAnswer);
    await k.list.decideSession(sessionRequest(), context(), () => rulesSession);
    const sent = k.deciders["A"]!.requests[0] as { candidates: unknown };
    expect(sent.candidates).toEqual(candidates);
  });

  test("offered efforts end at xhigh and context carries the target mix and risk", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    k.deciders["A"]!.answerNext("session", sessionAnswer);
    const ctx = context({ supportedEfforts: ["low", "high", "xhigh", "max"] });
    await k.list.decideSession(
      sessionRequest({ offeredEfforts: ["max"] }),
      ctx,
      () => rulesSession,
    );
    const sent = k.deciders["A"]!.requests[0] as { offeredEfforts: string[]; context: string };
    expect(sent.offeredEfforts).toEqual(["low", "high", "xhigh"]);
    expect(decodeDeciderContext(sent.context)).toEqual({
      targetMix: MODE_TARGETS["standard"],
      riskSignals: ["touches-auth"],
    });
  });
});

describe("session walk", () => {
  test("timeout falls through; rules thunk is not called", async () => {
    const k = await buildKit({ entryIds: ["A", "B"] });
    k.deciders["A"]!.stallNext("session");
    k.deciders["B"]!.answerNext("session", sessionAnswer);
    const { calls, rules } = spyRules(rulesSession);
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
    k.deciders["A"]!.answerNext("session", { ...sessionAnswer, model: ref("m3"), effort: "xhigh" });
    const r = await k.list.decideSession(sessionRequest(), context(), () => rulesSession);
    expect(r.ok && r.value.value).toEqual({ model: ref("m3"), effort: "xhigh", reason: "fits" });
  });

  test("all failing calls the thunk once with entry rules", async () => {
    const k = await buildKit({ entryIds: ["A", "B"] });
    k.deciders["A"]!.stallNext("session");
    k.deciders["B"]!.stallNext("session");
    const { calls, rules } = spyRules(rulesSession);
    const r = await k.list.decideSession(sessionRequest(), context(), rules);
    expect(calls.n).toBe(1);
    expect(r.ok && [r.value.entry, r.value.failedEntries, r.value.source, r.value.value]).toEqual([
      "rules",
      ["A", "B"],
      "rules",
      rulesSession,
    ]);
  });

  test("no enabled entry calls the thunk once with no failures", async () => {
    const k = await buildKit({ entryIds: [] });
    const { calls, rules } = spyRules(rulesSession);
    const r = await k.list.decideSession(sessionRequest(), context(), rules);
    expect(calls.n).toBe(1);
    expect(r.ok && r.value.failedEntries).toEqual([]);
  });

  test("an unoffered model is rejected and never returned", async () => {
    const k = await buildKit({ entryIds: ["A", "B"] });
    k.deciders["A"]!.answerNext("session", { ...sessionAnswer, model: ref("zzz") });
    k.deciders["B"]!.answerNext("session", sessionAnswer);
    const r = await k.list.decideSession(sessionRequest(), context(), () => rulesSession);
    expect(r.ok && [r.value.entry, r.value.failedEntries]).toEqual(["B", ["A"]]);
    const recorded = await k.store.listDecisions(context().changeId!);
    expect(JSON.stringify(recorded)).not.toContain("zzz");
  });

  test("an unoffered effort is rejected", async () => {
    const k = await buildKit({ entryIds: ["A", "B"] });
    k.deciders["A"]!.answerNext("session", { ...sessionAnswer, effort: "max" });
    k.deciders["B"]!.answerNext("session", sessionAnswer);
    const r = await k.list.decideSession(sessionRequest(), context(), () => rulesSession);
    expect(r.ok && [r.value.entry, r.value.failedEntries]).toEqual(["B", ["A"]]);
  });

  test("a port that does not validate cannot leak an unoffered answer", async () => {
    const k = await buildKit({ entryIds: ["A", "B"] });
    k.deciders["A"]!.decideSession = async () => ({
      ok: true,
      value: { model: ref("zzz"), effort: "max", reason: "x" },
    });
    k.deciders["B"]!.answerNext("session", sessionAnswer);
    const r = await k.list.decideSession(sessionRequest(), context(), () => rulesSession);
    expect(r.ok && [r.value.entry, r.value.failedEntries, r.value.value.model]).toEqual([
      "B",
      ["A"],
      ref("m1"),
    ]);
    expect(JSON.stringify(await k.store.listDecisions(context().changeId!))).not.toContain("zzz");
  });

  test("an adapter that throws counts as a failed entry", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    k.deciders["A"]!.decideSession = () => Promise.reject(new Error("boom"));
    const r = await k.list.decideSession(sessionRequest(), context(), () => rulesSession);
    expect(r.ok && r.value.entry).toBe("rules");
  });
});

describe("build-mode and scoring", () => {
  test("build mode answered by an entry", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    k.deciders["A"]!.answerNext("buildMode", { buildMode: "subagent", reason: "big" });
    const { calls, rules } = spyRules(rulesBuild);
    const r = await k.list.decideBuildMode(buildModeRequest, context(), rules);
    expect(r.ok && [r.value.value.buildMode, r.value.entry]).toEqual(["subagent", "A"]);
    expect(calls.n).toBe(0);
  });

  test("build mode falls back to rules", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    k.deciders["A"]!.failNext("buildMode", "unavailable");
    const { calls, rules } = spyRules(rulesBuild);
    const r = await k.list.decideBuildMode(buildModeRequest, context(), rules);
    expect(calls.n).toBe(1);
    expect(r.ok && [r.value.value, r.value.entry]).toEqual([rulesBuild, "rules"]);
  });

  test("scoring with every entry failed is unavailable and still recorded and published", async () => {
    const k = await buildKit({ entryIds: ["A", "B"] });
    k.deciders["A"]!.stallNext("scoring");
    k.deciders["B"]!.stallNext("scoring");
    const r = await k.list.scoreModel(scoringRequest, context());
    expect(!r.ok && r.error.code).toBe("unavailable");
    const [rec] = await k.store.listDecisions(context().changeId!);
    expect([rec?.kind, rec?.entry, rec?.failedEntries]).toEqual(["scoring", "rules", ["A", "B"]]);
    expect(k.bus.published).toHaveLength(1);
  });

  test("scoring is returned, not applied", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    k.deciders["A"]!.answerNext("scoring", scoringAnswer);
    const r = await k.list.scoreModel(scoringRequest, context());
    expect(r.ok && [r.value.value.tier, r.value.entry]).toEqual(["deep", "A"]);
  });
});
