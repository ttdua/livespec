import { describe, expect, test } from "bun:test";
import { isRecord, type EffortDecisionRequest } from "@livespec/contracts";
import type { DecisionContext } from "./types.ts";
import { buildKit, CHANGE, context, SESSION } from "../testing/service-kit.ts";

const req: EffortDecisionRequest = {
  requestId: "req-e",
  sessionId: SESSION,
  currentEffort: "medium",
  offeredEfforts: ["low"],
  context: "",
};
const P = { low: 0.1, medium: 0.2, high: 0.5, xhigh: 0.2 };

describe("effort decision", () => {
  test("score, level, margin and no-op are recorded", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    k.decider("A").answerNext("effort", { effort: "high", reason: "r", probabilities: P });
    const r = await k.list.decideEffort(req, context({ current: "high" }));
    expect(r.ok && [r.value.value.level, r.value.value.score, r.value.entry]).toEqual([
      "high",
      1.8,
      "A",
    ]);
    const [rec] = await k.store.listDecisions(CHANGE);
    expect(rec?.effort).toMatchObject({ score: 1.8, level: "high", noop: true, probabilities: P });
    expect(rec?.effort?.params).toMatchObject({
      lowMax: 0.38,
      mediumMax: 0.98,
      highMax: 1.83,
      lowerMargin: 0.1,
    });
    expect(k.bus.published).toHaveLength(1);
  });

  test("offered efforts sent are offerable and the stored mode parameters are used", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    await k.store.saveParameters({
      mode: "standard",
      lowMax: 0.5,
      mediumMax: 1,
      highMax: 1.7,
      lowerMargin: 0.1,
    });
    k.decider("A").answerNext("effort", { effort: "high", reason: "r", probabilities: P });
    const r = await k.list.decideEffort(req, context({ current: "low" }));
    const sent = k.decider("A").requests[0];
    expect(isRecord(sent) ? sent["offeredEfforts"] : undefined).toEqual([
      "low",
      "medium",
      "high",
      "xhigh",
    ]);
    expect(r.ok && r.value.value.level).toBe("xhigh");
  });

  test("no probabilities: all-zero map uses the answer's own level", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    k.decider("A").answerNext("effort", {
      effort: "high",
      reason: "r",
      probabilities: { low: 0, medium: 0, high: 0, xhigh: 0 },
    });
    const r = await k.list.decideEffort(req, context());
    expect(r.ok && [r.value.value.level, r.value.value.score]).toEqual(["high", undefined]);
  });

  test("current max does not crash the lowering comparison", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    k.decider("A").answerNext("effort", {
      effort: "low",
      reason: "r",
      probabilities: { low: 1, medium: 0, high: 0, xhigh: 0 },
    });
    const r = await k.list.decideEffort(req, context({ current: "max" }));
    expect(r.ok && r.value.value.level).toBe("low");
  });

  test("a repeated milestone id returns the recorded decision with no entry call", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    k.decider("A").answerNext("effort", { effort: "high", reason: "r", probabilities: P });
    const first = await k.list.decideEffort(req, context());
    const second = await k.list.decideEffort(req, context());
    expect(k.decider("A").requests).toHaveLength(1);
    expect(second.ok && first.ok && second.value.recordId === first.value.recordId).toBe(true);
    expect(k.bus.published).toHaveLength(1);
  });

  test("two concurrent calls for one id make one entry call and one record", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    k.decider("A").answerNext("effort", { effort: "high", reason: "r", probabilities: P });
    const [a, b] = await Promise.all([
      k.list.decideEffort(req, context()),
      k.list.decideEffort(req, context()),
    ]);
    expect(k.decider("A").requests).toHaveLength(1);
    expect(a.ok && b.ok && a.value.recordId === b.value.recordId).toBe(true);
    expect(await k.store.listDecisions(CHANGE)).toHaveLength(1);
  });

  test("a store decision-exists conflict returns the stored decision", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    k.decider("A").answerNext("effort", { effort: "high", reason: "r", probabilities: P });
    const real = k.store.findDecisionsByTriggers.bind(k.store);
    let hidden = true;
    k.store.findDecisionsByTriggers = async (s, ids) =>
      hidden ? { decided: new Set() } : real(s, ids);
    const winner = {
      id: "event-w",
      projectId: context().projectId,
      changeId: CHANGE,
      sessionId: SESSION,
      triggers: [{ kind: "phase" as const, id: "m-1" }],
      kind: "effort" as const,
      requestId: "x",
      occurredAt: new Date(),
      entry: "Z",
      failedEntries: [],
      answer: null,
      reason: "won",
      effort: {
        params: { mode: "standard" as const, lowMax: 1, mediumMax: 2, highMax: 3, lowerMargin: 0 },
        level: "low" as const,
        noop: false,
      },
    };
    await k.store.insertDecision(winner);
    const pending = k.list.decideEffort(req, context());
    await Promise.resolve();
    hidden = false;
    const r = await pending;
    expect(r.ok && [r.value.entry, r.value.recordId]).toEqual(["Z", "event-w"]);
    expect(k.bus.published).toHaveLength(0);
  });

  test("failure keeps the level, records rules with failed entries, no retry", async () => {
    const k = await buildKit({ entryIds: ["A", "B"] });
    k.decider("A").stallNext("effort");
    k.decider("B").failNext("effort", "unavailable");
    const r = await k.list.decideEffort(req, context({ current: "high" }));
    expect(
      r.ok && [r.value.value.level, r.value.source, r.value.entry, r.value.failedEntries],
    ).toEqual(["high", "kept", "rules", ["A", "B"]]);
    const again = await k.list.decideEffort(req, context({ current: "high" }));
    expect(k.decider("A").requests).toHaveLength(1);
    expect(again.ok && [again.value.source, again.value.value.level]).toEqual(["kept", "high"]);
    expect(k.bus.published).toHaveLength(1);
  });

  test("fix round 5 records entry rules and makes no call", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    const r = await k.list.decideEffort(
      req,
      context({ fixRound: 5, sessionKind: "subagent", breaksCache: true }),
    );
    expect(r.ok && [r.value.value.level, r.value.entry, r.value.source]).toEqual([
      "max",
      "rules",
      "rules",
    ]);
    expect(k.decider("A").requests).toHaveLength(0);
    expect(k.bus.published).toHaveLength(1);
  });

  test("fix round 5 on a model without max uses its highest level", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    const r = await k.list.decideEffort(req, context({ fixRound: 5, highest: "xhigh" }));
    expect(r.ok && r.value.value.level).toBe("xhigh");
  });

  const withoutMilestone = (): DecisionContext => {
    const { milestone: _omitted, ...rest } = context();
    return rest;
  };
  test.each<[string, DecisionContext]>([
    ["chat message", withoutMilestone()],
    ["flagged model", context({ breaksCache: true })],
    ["subagent", context({ sessionKind: "subagent" })],
  ])("%s keeps the level with no call", async (_n, ctx) => {
    const k = await buildKit({ entryIds: ["A"] });
    const r = await k.list.decideEffort(req, ctx);
    expect(r.ok && [r.value.source, r.value.value.level]).toEqual(["kept", "medium"]);
    expect(k.decider("A").requests).toHaveLength(0);
    expect(k.bus.published).toHaveLength(0);
  });

  test("without a session the dedupe key is the milestone id alone", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    k.decider("A").answerNext("effort", { effort: "high", reason: "r", probabilities: P });
    const { sessionId: _omitted, ...ctx } = context();
    const [a, b] = await Promise.all([
      k.list.decideEffort(req, ctx),
      k.list.decideEffort(req, ctx),
    ]);
    expect(k.decider("A").requests).toHaveLength(1);
    expect(a.ok && b.ok && a.value.recordId === b.value.recordId).toBe(true);
  });
});
