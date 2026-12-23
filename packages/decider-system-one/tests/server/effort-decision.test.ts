import { describe, expect, test } from "bun:test";
import { isRecord, type EffortDecisionRequest, type TimelineEvent } from "@livespec/contracts";
import { RUBRIC_VERSION } from "../../src/domain/rubric.ts";
import { milestoneRecord, sessionRecord } from "../testing/tuning-records.ts";
import { defined } from "../testing/defined.ts";
import type { DeciderStore } from "../../src/server/ports.ts";
import { memoryDeciderStore } from "../fakes/memory-store.ts";
import type { DecisionContext } from "../../src/server/types.ts";
import type { EffortTrigger } from "../../src/domain/triggers.ts";
import { buildKit, CHANGE, context, SESSION } from "../testing/service-kit.ts";

type Kit = Awaited<ReturnType<typeof buildKit>>;

/** The triggers the decider saw in its n-th request context. */
function sentTriggers(k: Kit, n: number): { kind: string; text: string }[] {
  const sent = k.decider("A").requests[n];
  const raw = isRecord(sent) && typeof sent["context"] === "string" ? sent["context"] : "{}";
  const parsed: unknown = JSON.parse(raw);
  const list = isRecord(parsed) ? parsed["triggers"] : undefined;
  return Array.isArray(list) ? list : [];
}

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
      context({
        fixRound: 5,
        sessionKind: "subagent",
        breaksCache: true,
        riskSignals: ["migration"],
      }),
    );
    expect(r.ok && [r.value.value.level, r.value.entry, r.value.source]).toEqual([
      "max",
      "rules",
      "rules",
    ]);
    const [rec] = await k.store.listDecisions(CHANGE);
    expect(rec?.effort).not.toHaveProperty("risk");
    expect(k.decider("A").requests).toHaveLength(0);
    expect(k.bus.published).toHaveLength(1);
  });

  test("fix round 5 on a model without max uses its highest level", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    const r = await k.list.decideEffort(req, context({ fixRound: 5, highest: "xhigh" }));
    expect(r.ok && r.value.value.level).toBe("xhigh");
  });

  test.each<[string, DecisionContext]>([
    ["empty batch", context({ triggers: [] })],
    ["flagged model", context({ breaksCache: true })],
    ["subagent", context({ sessionKind: "subagent" })],
  ])("%s keeps the level with no call", async (_n, ctx) => {
    const k = await buildKit({ entryIds: ["A"] });
    const r = await k.list.decideEffort(req, ctx);
    expect(r.ok && [r.value.source, r.value.value.level]).toEqual(["kept", "medium"]);
    expect(k.decider("A").requests).toHaveLength(0);
    expect(k.bus.published).toHaveLength(0);
  });

  test("without a session the dedupe key is the trigger ids alone", async () => {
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

  const trig = (id: string, kind: EffortTrigger["kind"] = "chat", text = id): EffortTrigger => ({
    kind,
    id,
    text,
  });
  const answerEffort = (k: Kit, level = "high"): void =>
    k.decider("A").answerNext("effort", { effort: level as "high", reason: "r", probabilities: P });

  test("Chat message asks", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    answerEffort(k);
    const r = await k.list.decideEffort(req, context({ triggers: [trig("c1")] }));
    expect(r.ok && r.value.source).toBe("decider");
    expect(k.decider("A").requests).toHaveLength(1);
  });

  test("One call for a batch", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    answerEffort(k);
    const triggers = [trig("c1", "chat"), trig("r1", "review-comment"), trig("f1", "ci-failed")];
    await k.list.decideEffort(req, context({ triggers }));
    expect(k.decider("A").requests).toHaveLength(1);
    const records = await k.store.listDecisions(CHANGE);
    expect(records).toHaveLength(1);
    expect(records[0]?.triggers).toEqual([
      { kind: "chat", id: "c1" },
      { kind: "review-comment", id: "r1" },
      { kind: "ci-failed", id: "f1" },
    ]);
  });

  test("Decided ids leave the batch", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    answerEffort(k);
    await k.list.decideEffort(req, context({ triggers: [trig("a")] }));
    answerEffort(k);
    await k.list.decideEffort(req, context({ triggers: [trig("a"), trig("b")] }));
    expect(k.decider("A").requests).toHaveLength(2);
    expect(sentTriggers(k, 1)).toEqual([{ kind: "chat", text: "b" }]);
  });

  test("Dedupe on the milestone id", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    answerEffort(k);
    const ctx = context({ triggers: [trig("m", "gate")] });
    const first = await k.list.decideEffort(req, ctx);
    const second = await k.list.decideEffort(req, ctx);
    expect(k.decider("A").requests).toHaveLength(1);
    expect(first.ok && second.ok && first.value.recordId === second.value.recordId).toBe(true);
  });

  test("Dedupe on the trigger id", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    answerEffort(k);
    const ctx = context({ triggers: [trig("c1")] });
    const first = await k.list.decideEffort(req, ctx);
    const second = await k.list.decideEffort(req, ctx);
    expect(k.decider("A").requests).toHaveLength(1);
    expect(first.ok && second.ok && first.value.recordId === second.value.recordId).toBe(true);
  });

  test("a duplicate trigger id inside one batch decides once and commits", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    answerEffort(k);
    const r = await k.list.decideEffort(req, context({ triggers: [trig("d"), trig("d")] }));
    expect(r.ok && r.value.source).toBe("decider");
    expect(await k.store.listDecisions(CHANGE)).toHaveLength(1);
  });

  test("without session and triggers concurrent calls do not share an outcome", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    const { sessionId: _omitted, ...ctx } = context({ fixRound: 5, triggers: [] });
    const [a, b] = await Promise.all([
      k.list.decideEffort({ ...req, requestId: "x1" }, ctx),
      k.list.decideEffort({ ...req, requestId: "x2" }, ctx),
    ]);
    expect(a.ok && b.ok && a.value.recordId !== b.value.recordId).toBe(true);
  });

  test("an already decided batch is flagged as replayed", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    answerEffort(k);
    const ctx = context({ triggers: [trig("c1")] });
    const first = await k.list.decideEffort(req, ctx);
    const second = await k.list.decideEffort(req, ctx);
    expect(first.ok && first.value.replayed).toBeUndefined();
    expect(second.ok && second.value.replayed).toBe(true);
  });

  test("partial overlap: {a,b} then {b,c} concurrently asks c once and records b once", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    answerEffort(k);
    answerEffort(k);
    const [one, two] = await Promise.all([
      k.list.decideEffort(req, context({ triggers: [trig("a"), trig("b")] })),
      k.list.decideEffort(req, context({ triggers: [trig("b"), trig("c")] })),
    ]);
    expect(one.ok && two.ok).toBe(true);
    expect(k.decider("A").requests).toHaveLength(2);
    expect(sentTriggers(k, 1)).toEqual([{ kind: "chat", text: "c" }]);
    const ids = (await k.store.listDecisions(CHANGE)).flatMap(
      (r) => r.triggers?.map((t) => t.id) ?? [],
    );
    expect(ids.toSorted()).toEqual(["a", "b", "c"]);
  });

  test("Trigger decision lowers the level", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    k.decider("A").answerNext("effort", {
      effort: "medium",
      reason: "r",
      probabilities: { low: 0.15, medium: 0.85, high: 0, xhigh: 0 },
    });
    const r = await k.list.decideEffort(req, context({ current: "high", triggers: [trig("c1")] }));
    expect(r.ok && [r.value.value.score, r.value.value.level]).toEqual([0.85, "medium"]);
  });

  test("Effort named in a message is not an override", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    answerEffort(k);
    const r = await k.list.decideEffort(
      req,
      context({ triggers: [trig("c1", "chat", "use max effort now")] }),
    );
    expect(k.decider("A").requests).toHaveLength(1);
    expect(r.ok && r.value.value.level).toBe("high");
  });

  test("Failure keeps the level for a batch and each id alone", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    k.decider("A").failNext("effort", "unavailable");
    const r = await k.list.decideEffort(
      req,
      context({ current: "high", triggers: [trig("a"), trig("b")] }),
    );
    expect(r.ok && [r.value.source, r.value.value.level]).toEqual(["kept", "high"]);
    for (const id of ["a", "b"]) {
      const again = await k.list.decideEffort(
        req,
        context({ current: "high", triggers: [trig(id)] }),
      );
      expect(again.ok && again.value.source).toBe("kept");
    }
    expect(k.decider("A").requests).toHaveLength(1);
  });

  test("Fix round five decides its triggers", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    const ctx = context({ fixRound: 5, triggers: [trig("c1")] });
    const first = await k.list.decideEffort(req, ctx);
    expect(first.ok && first.value.entry).toBe("rules");
    const second = await k.list.decideEffort(req, context({ triggers: [trig("c1")] }));
    expect(second.ok && first.ok && second.value.recordId === first.value.recordId).toBe(true);
    expect(k.decider("A").requests).toHaveLength(0);
  });

  test("Trigger text and count are bounded", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    answerEffort(k);
    const triggers = Array.from({ length: 25 }, (_, i) => trig(`t${i}`, "chat", "x".repeat(3000)));
    await k.list.decideEffort(req, context({ triggers }));
    const sent = sentTriggers(k, 0);
    expect(sent).toHaveLength(20);
    expect(sent.every((t) => t.text.length === 2000)).toBe(true);
    const [rec] = await k.store.listDecisions(CHANGE);
    expect(rec?.triggers).toHaveLength(25);
  });

  test("Records keep mode, role and trigger kinds", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    answerEffort(k);
    await k.list.decideEffort(
      req,
      context({ mode: "premium", triggers: [trig("g", "gate"), trig("i", "instruction")] }),
    );
    const [rec] = await k.store.listDecisions(CHANGE);
    expect(rec).toMatchObject({
      mode: "premium",
      triggers: [
        { kind: "gate", id: "g" },
        { kind: "instruction", id: "i" },
      ],
    });
    expect(rec?.role).toBeUndefined();
  });

  test("request context carries the batch triggers", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    answerEffort(k);
    await k.list.decideEffort(req, context({ triggers: [trig("a", "phase", "hello")] }));
    expect(sentTriggers(k, 0)).toEqual([{ kind: "phase", text: "hello" }]);
  });

  describe("risk floor", () => {
    const MEDP = { low: 0.15, medium: 0.85, high: 0, xhigh: 0 };
    const signal = { riskSignals: ["migration"] };
    const answerWith = (k: Kit, probabilities: typeof MEDP) =>
      k.decider("A").answerNext("effort", { effort: "low", reason: "r", probabilities });
    const LOW_RISK = { irreversible: 0.05, security: 0.05 };
    const riskAnswer = (k: Kit, riskProbabilities: Record<string, number>, entry = "A") =>
      k.decider(entry).answerNext("effort", {
        effort: "medium",
        reason: "r",
        probabilities: MEDP,
        riskProbabilities,
      });
    const chat = (id: string, text: string) => ({
      triggers: [{ kind: "chat" as const, id, text }],
    });
    const AUTH = "this turned out to touch authentication";

    test("Floor on an effort re-decision", async () => {
      const k = await buildKit({ entryIds: ["A"] });
      answerWith(k, { low: 1, medium: 0, high: 0, xhigh: 0 });
      const r = await k.list.decideEffort(req, context({ ...signal, current: "high" }));
      expect(r.ok && [r.value.value.level, r.value.value.noop]).toEqual(["high", true]);
      const [rec] = await k.store.listDecisions(CHANGE);
      expect(rec?.effort?.level).toBe("high");
      expect(rec?.effort?.risk).toEqual({
        signals: ["migration"],
        threshold: 0.7,
        floor: { from: "low", cause: "signal" },
      });
    });

    test("a replayed floored decision keeps the risk block of its record", async () => {
      const k = await buildKit({ entryIds: ["A"] });
      answerWith(k, { low: 1, medium: 0, high: 0, xhigh: 0 });
      const first = await k.list.decideEffort(req, context({ ...signal, current: "high" }));
      const replay = await k.list.decideEffort(req, context({ ...signal, current: "high" }));
      const [rec] = await k.store.listDecisions(CHANGE);
      expect(replay.ok && first.ok && replay.value.recordId === first.value.recordId).toBe(true);
      expect(replay.ok && replay.value.value.risk).toEqual(rec?.effort?.risk);
      expect(replay.ok && replay.value.value.risk).toBeDefined();
    });

    test("no signal gives the answered level", async () => {
      const k = await buildKit({ entryIds: ["A"] });
      answerWith(k, { low: 1, medium: 0, high: 0, xhigh: 0 });
      const r = await k.list.decideEffort(req, context({ current: "high" }));
      expect(r.ok && r.value.value.level).toBe("low");
    });

    test("Answer floor is not carried to re-decisions", async () => {
      const k = await buildKit({ entryIds: ["A"] });
      const record = sessionRecord({ sessionId: "session-1", effortScore: 0.85 });
      const risk = {
        signals: [],
        probabilities: { irreversible: 0.85 },
        threshold: 0.7,
        floor: { from: "medium" as const, cause: "answer" as const },
      };
      const stored = await k.store.insertDecision({
        ...record,
        effort: { ...defined(record.effort), level: "high", risk },
      });
      expect(stored.ok).toBe(true);
      riskAnswer(k, LOW_RISK);
      const r = await k.list.decideEffort(req, context({ current: "high" }));
      expect(r.ok && r.value.value.level).toBe("medium");
    });

    test("Risk answer floors an effort re-decision", async () => {
      const k = await buildKit({ entryIds: ["A"] });
      riskAnswer(k, { irreversible: 0.2, security: 0.9 });
      const r = await k.list.decideEffort(req, context(chat("c-1", AUTH)));
      expect(r.ok && [r.value.value.level, r.value.value.noop]).toEqual(["high", false]);
      const [rec] = await k.store.listDecisions(CHANGE);
      expect(rec?.effort?.score).toBe(0.85);
      expect(rec?.effort?.risk).toEqual({
        signals: [],
        probabilities: { irreversible: 0.2, security: 0.9 },
        threshold: 0.7,
        floor: { from: "medium", cause: "answer" },
      });
    });

    test("Low risk answers let a re-decision lower the effort", async () => {
      const k = await buildKit({ entryIds: ["A"] });
      riskAnswer(k, LOW_RISK);
      const r = await k.list.decideEffort(req, context({ current: "high" }));
      expect(r.ok && r.value.value.level).toBe("medium");
      const [rec] = await k.store.listDecisions(CHANGE);
      expect(rec?.effort?.risk?.probabilities).toEqual(LOW_RISK);
      expect(rec?.effort?.risk?.floor).toBeUndefined();
    });

    test("Threshold holds on an effort re-decision", async () => {
      const k = await buildKit({ entryIds: ["A"] });
      riskAnswer(k, { security: 0.7 });
      const r = await k.list.decideEffort(req, context({ current: "medium" }));
      expect(r.ok && r.value.value.level).toBe("medium");
      const [rec] = await k.store.listDecisions(CHANGE);
      expect(rec?.effort?.risk?.probabilities).toEqual({ security: 0.7 });
      expect(rec?.effort?.risk?.floor).toBeUndefined();
    });

    test("Floor of an earlier re-decision is not carried", async () => {
      const k = await buildKit({ entryIds: ["A"] });
      riskAnswer(k, { security: 0.9 });
      const first = await k.list.decideEffort(req, context(chat("c-1", AUTH)));
      riskAnswer(k, LOW_RISK);
      const second = await k.list.decideEffort(
        req,
        context({ ...chat("c-2", "that part was dropped"), current: "high" }),
      );
      expect(first.ok && first.value.value.level).toBe("high");
      expect(second.ok && second.value.value.level).toBe("medium");
      const records = await k.store.listDecisions(CHANGE);
      expect(records.map((r) => r.effort?.level)).toEqual(["high", "medium"]);
    });

    test("Effort answer without risk answers is accepted", async () => {
      const k = await buildKit({ entryIds: ["A"] });
      k.decider("A").answerNext("effort", { effort: "medium", reason: "r", probabilities: MEDP });
      const r = await k.list.decideEffort(req, context({ current: "medium" }));
      expect(r.ok && [r.value.entry, r.value.value.level]).toEqual(["A", "medium"]);
      const [rec] = await k.store.listDecisions(CHANGE);
      expect(rec?.effort?.risk).toEqual({ signals: [], threshold: 0.7 });
    });

    test("Invalid risk answer of an effort decision asks the next entry", async () => {
      const k = await buildKit({ entryIds: ["A", "B"] });
      riskAnswer(k, { security: 1.4 });
      riskAnswer(k, LOW_RISK, "B");
      const r = await k.list.decideEffort(req, context());
      expect(r.ok && [r.value.entry, r.value.failedEntries]).toEqual(["B", ["A"]]);
      const [rec] = await k.store.listDecisions(CHANGE);
      expect(rec).toMatchObject({ entry: "B", failedEntries: ["A"] });
    });

    test("an answer floor back to the current level is a no-op", async () => {
      const k = await buildKit({ entryIds: ["A"] });
      riskAnswer(k, { security: 0.9 });
      const r = await k.list.decideEffort(req, context({ current: "high" }));
      expect(r.ok && [r.value.value.level, r.value.value.noop]).toEqual(["high", true]);
      const [rec] = await k.store.listDecisions(CHANGE);
      expect(rec?.effort?.risk?.floor).toEqual({ from: "medium", cause: "answer" });
    });

    test("a replayed answer floor keeps its probabilities", async () => {
      const k = await buildKit({ entryIds: ["A"] });
      riskAnswer(k, { security: 0.9 });
      await k.list.decideEffort(req, context(chat("c-1", AUTH)));
      const replay = await k.list.decideEffort(req, context(chat("c-1", AUTH)));
      expect(replay.ok && replay.value.replayed).toBe(true);
      expect(replay.ok && replay.value.value.risk?.probabilities).toEqual({ security: 0.9 });
      expect(replay.ok && replay.value.value.risk?.floor).toEqual({
        from: "medium",
        cause: "answer",
      });
      expect(k.decider("A").requests).toHaveLength(1);
      expect(await k.store.listDecisions(CHANGE)).toHaveLength(1);
    });

    test("Effort request carries signals and no risk question", async () => {
      const k = await buildKit({ entryIds: ["A"] });
      const r = await k.list.decideEffort(
        req,
        context({ ...signal, ...chat("c-1", "x"), supportedEfforts: ["high"] }),
      );
      expect(r.ok && r.value.value.level).toBe("high");
      expect(k.decider("A").requests).toHaveLength(0);
    });

    test("lowering check keeps high with a signal: noop, no floor", async () => {
      const k = await buildKit({ entryIds: ["A"] });
      answerWith(k, { low: 0.1, medium: 0.2, high: 0.5, xhigh: 0.2 });
      const r = await k.list.decideEffort(req, context({ ...signal, current: "high" }));
      expect(r.ok && [r.value.value.level, r.value.value.noop]).toEqual(["high", true]);
      const [rec] = await k.store.listDecisions(CHANGE);
      expect(rec?.effort?.risk?.floor).toBeUndefined();
    });

    test("every entry failed keeps the level with no risk block", async () => {
      const k = await buildKit({ entryIds: ["A"] });
      k.decider("A").stallNext("effort");
      const r = await k.list.decideEffort(req, context({ ...signal, current: "low" }));
      expect(r.ok && [r.value.source, r.value.value.level]).toEqual(["kept", "low"]);
      const [rec] = await k.store.listDecisions(CHANGE);
      expect(rec?.effort).not.toHaveProperty("risk");
    });
  });
});

describe("effort decision timeline and record", () => {
  const at = (minute: number) => new Date(Date.UTC(2026, 5, 1, 9, minute));
  const attempt = (minute: number): TimelineEvent => ({
    at: at(minute),
    type: "attempt",
    round: 1,
    outcome: "red",
  });
  const answer = (k: Kit) =>
    k.decider("A").answerNext("effort", { effort: "high", reason: "r", probabilities: P });
  const sentTimeline = (k: Kit) => {
    const sent = k.decider("A").requests[0];
    return isRecord(sent) ? sent["timeline"] : undefined;
  };
  const seedSession = async (k: Kit) => {
    const session = sessionRecord({ sessionId: "session-1", at: at(0) });
    await k.store.insertDecision(session);
    await k.store.insertDecision(
      milestoneRecord({ sessionId: "session-1", kind: "gate", level: "high", at: at(41) }),
    );
  };

  test("timeline of decisions and caller events reaches the entry", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    await seedSession(k);
    answer(k);
    await k.list.decideEffort(
      { ...req, events: { events: [attempt(20)], truncated: false } },
      context(),
    );
    const timeline = sentTimeline(k);
    const events =
      isRecord(timeline) && Array.isArray(timeline["events"]) ? timeline["events"] : [];
    expect(events.map((e) => (isRecord(e) ? e["type"] : undefined))).toEqual([
      "decided",
      "attempt",
      "decided",
    ]);
  });

  test("failed record read does not block", async () => {
    const base = memoryDeciderStore();
    const store: DeciderStore = {
      ...base,
      sessionRecords: async () => {
        throw new TypeError("secret-row");
      },
    };
    const k = await buildKit({ store, entryIds: ["A"] });
    answer(k);
    const r = await k.list.decideEffort(
      { ...req, events: { events: [attempt(20)], truncated: false } },
      context(),
    );
    expect(r.ok && r.value.source).toBe("decider");
    const timeline = sentTimeline(k);
    expect(isRecord(timeline) ? timeline["events"] : undefined).toHaveLength(1);
    const line = k.logger.lines.find((l) => l.level === "warn");
    expect(JSON.stringify(line)).toContain("TypeError");
    expect(JSON.stringify(line)).not.toContain("secret-row");
    expect(await k.store.listDecisions(CHANGE)).toHaveLength(1);
  });

  test("replayed batch reads no records", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    answer(k);
    await k.list.decideEffort(req, context());
    let reads = 0;
    const read = k.store.sessionRecords.bind(k.store);
    k.store.sessionRecords = async (...a) => {
      reads += 1;
      return read(...a);
    };
    const again = await k.list.decideEffort(req, context());
    expect(again.ok && again.value.replayed).toBe(true);
    expect(reads).toBe(0);
    expect(k.decider("A").requests).toHaveLength(1);
  });

  test("no session, no record read", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    let reads = 0;
    k.store.sessionRecords = async () => {
      reads += 1;
      return { efforts: [], truncated: false };
    };
    answer(k);
    const { sessionId: _s, ...noSession } = context();
    await k.list.decideEffort(req, noSession);
    expect(reads).toBe(0);
  });

  test("fix round five reads no records", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    let reads = 0;
    k.store.sessionRecords = async () => {
      reads += 1;
      return { efforts: [], truncated: false };
    };
    await k.list.decideEffort(req, context({ fixRound: 5 }));
    expect(reads).toBe(0);
  });

  test("effort record keeps the rubric version", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    const asked: EffortDecisionRequest = {
      ...req,
      brief: { kind: "change-main", name: "brief-marker" },
      events: {
        events: [{ at: at(20), type: "input", inputClass: "instruction", text: "event-marker" }],
        truncated: false,
      },
    };
    const chat = (id: string) => context({ triggers: [{ kind: "chat", id, text: "x" }] });
    answer(k);
    const answered = await k.list.decideEffort(asked, chat("m-1"));
    k.decider("A").stallNext("effort");
    const kept = await k.list.decideEffort(asked, chat("m-2"));
    expect(answered.ok && answered.value.source).toBe("decider");
    expect(kept.ok && kept.value.source).toBe("kept");
    const sent = JSON.stringify(k.decider("A").requests);
    expect(sent).toContain("brief-marker");
    expect(sent).toContain("event-marker");
    const records = await k.store.listDecisions(CHANGE);
    expect(records.map((r) => r.rubricVersion)).toEqual([RUBRIC_VERSION, RUBRIC_VERSION]);
    const stored = JSON.stringify(records);
    for (const text of ["brief-marker", "event-marker", "timeline"]) {
      expect(stored).not.toContain(text);
    }
  });

  test("risk floor still applies after the Score answer", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    k.decider("A").answerNext("effort", {
      effort: "low",
      reason: "r",
      probabilities: { low: 1, medium: 0, high: 0, xhigh: 0 },
    });
    const r = await k.list.decideEffort(
      req,
      context({ riskSignals: ["migration"], current: "low" }),
    );
    expect(r.ok && r.value.value.level).toBe("high");
  });
});

describe("single offerable effort", () => {
  test("single offered effort makes no call", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    const ctx = context({ current: "high", supportedEfforts: ["high", "max"] });
    const chat = { triggers: [{ kind: "chat" as const, id: "c-1", text: "x" }] };
    const r = await k.list.decideEffort(req, { ...ctx, ...chat });
    expect(k.decider("A").requests).toHaveLength(0);
    expect(r.ok && [r.value.entry, r.value.value.level, r.value.value.noop]).toEqual([
      "rules",
      "high",
      true,
    ]);
    const [rec] = await k.store.listDecisions(CHANGE);
    expect(rec?.entry).toBe("rules");
    expect(rec?.answer).toEqual({ effort: "high", reason: "single offered level" });
    expect(rec?.triggers).toEqual([{ kind: "chat", id: "c-1" }]);
    const again = await k.list.decideEffort(req, { ...ctx, ...chat });
    expect(again.ok && [again.value.replayed, again.value.recordId]).toEqual([
      true,
      r.ok ? r.value.recordId : "",
    ]);
    expect(k.decider("A").requests).toHaveLength(0);
  });

  test("single offered effort below the current level", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    const r = await k.list.decideEffort(
      req,
      context({
        current: "xhigh",
        supportedEfforts: ["medium"],
        riskSignals: ["migration"],
        triggers: [{ kind: "gate", id: "g-1", text: "" }],
      }),
    );
    expect(k.decider("A").requests).toHaveLength(0);
    expect(r.ok && [r.value.value.level, r.value.value.noop]).toEqual(["medium", false]);
  });

  test("no offerable effort keeps the level", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    const r = await k.list.decideEffort(
      req,
      context({ current: "high", supportedEfforts: ["max"] }),
    );
    expect(r.ok && [r.value.source, r.value.recordId, r.value.value.level]).toEqual([
      "kept",
      "",
      "high",
    ]);
    expect(k.decider("A").requests).toHaveLength(0);
    expect(await k.store.listDecisions(CHANGE)).toHaveLength(0);
  });

  test("fix round five wins over a single offered level", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    const r = await k.list.decideEffort(
      req,
      context({ current: "high", fixRound: 5, supportedEfforts: ["high", "max"] }),
    );
    expect(r.ok && r.value.value.level).toBe("max");
    const [rec] = await k.store.listDecisions(CHANGE);
    expect(rec?.reason).toBe("fix round 5 uses the highest supported level");
  });
});
