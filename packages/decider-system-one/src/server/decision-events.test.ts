import { describe, expect, test } from "bun:test";
import { buildKit, context, sessionAnswer, sessionRequest, ref } from "../testing/service-kit.ts";

const rules = () => ({ model: ref("m2"), effort: "low" as const, reason: "rules" });

describe("decision events", () => {
  test("one decider.decided after the record is stored", async () => {
    const k = await buildKit({ entryIds: ["A", "B"] });
    k.deciders["A"]!.stallNext("session");
    k.deciders["B"]!.answerNext("session", sessionAnswer);
    const seenAtPublish: number[] = [];
    k.bus.subscribe("decider.decided", async () => {
      seenAtPublish.push((await k.store.listDecisions(context().changeId!)).length);
    });
    await k.list.decideSession(sessionRequest(), context(), rules);
    expect(seenAtPublish).toEqual([1]);
    const [event] = k.bus.published;
    expect(event).toMatchObject({
      type: "decider.decided",
      projectId: context().projectId,
      payload: { decision: "session", entry: "B", failedEntries: ["A"] },
    });
    const [rec] = await k.store.listDecisions(context().changeId!);
    expect([rec?.entry, rec?.failedEntries, rec?.kind, rec?.requestId]).toEqual([
      "B",
      ["A"],
      "session",
      "req-1",
    ]);
  });

  test("rules fallback is published with entry rules and the failed entries", async () => {
    const k = await buildKit({ entryIds: ["A", "B"] });
    k.deciders["A"]!.stallNext("session");
    k.deciders["B"]!.stallNext("session");
    await k.list.decideSession(sessionRequest(), context(), rules);
    expect(k.bus.published[0]).toMatchObject({
      payload: { entry: "rules", failedEntries: ["A", "B"] },
    });
  });

  test("a rejecting bus does not fail the decision", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    k.deciders["A"]!.answerNext("session", sessionAnswer);
    k.bus.publish = () => Promise.reject(new Error("bus down"));
    const r = await k.list.decideSession(sessionRequest(), context(), rules);
    expect(r.ok).toBe(true);
    expect(await k.store.listDecisions(context().changeId!)).toHaveLength(1);
  });

  test("a failing insertDecision fails the decision and publishes nothing", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    k.deciders["A"]!.answerNext("session", sessionAnswer);
    k.store.insertDecision = () => Promise.reject(new Error("disk full"));
    const r = await k.list.decideSession(sessionRequest(), context(), rules);
    expect(!r.ok && r.error.code).toBe("store-failed");
    expect(k.bus.published).toHaveLength(0);
  });
});
