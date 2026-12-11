import { afterEach, describe, expect, test } from "bun:test";
import type { OutboxTables } from "@livespec/store";
import { createTestStore, type TestStore } from "@livespec/store/testing";
import { decidersMigrations, sqliteDeciderStore, type DecidersTables } from "../store/index.ts";
import {
  CHANGE,
  buildKit,
  buildModeRequest,
  context,
  ref,
  scoringRequest,
  sessionAnswer,
  sessionRequest,
} from "../testing/service-kit.ts";
import type { DeciderStore } from "./ports.ts";
import { SequentialIdGenerator } from "@livespec/contracts/fakes";
import { idOf, type EffortDecisionRequest } from "@livespec/contracts";

const ids = new SequentialIdGenerator();
type Db = OutboxTables & DecidersTables;

const rules = () => ({ model: ref("m2"), effort: "low" as const, reason: "rules" });
const effortReq: EffortDecisionRequest = {
  requestId: "req-e",
  sessionId: idOf("session", "session-1"),
  currentEffort: "medium",
  offeredEfforts: ["low"],
  context: "",
};
const P = { low: 0.1, medium: 0.2, high: 0.5, xhigh: 0.2 };

describe("decider list on SQLite", () => {
  let db: TestStore<Db> | undefined;
  afterEach(async () => {
    await db?.dispose();
    db = undefined;
  });

  async function open(): Promise<DeciderStore> {
    db = await createTestStore<Db>({ modules: [decidersMigrations] });
    return sqliteDeciderStore(db.db);
  }

  test("all four kinds, rotation, fallbacks and a restart on the same store", async () => {
    const store = await open();
    const k = await buildKit({ store, ids });
    await k.list.setStrategy("round-robin");

    // session: round-robin start rotates A, B, C
    const winners: string[] = [];
    for (let i = 0; i < 3; i++) {
      for (const id of ["A", "B", "C"]) k.deciders[id]!.answerNext("session", sessionAnswer);
      const r = await k.list.decideSession(sessionRequest(), context(), rules);
      if (r.ok) winners.push(r.value.entry);
    }
    expect(winners).toEqual(["A", "B", "C"]);

    // build mode: fallback to rules
    for (const id of ["A", "B", "C"]) k.deciders[id]!.failNext("buildMode", "timeout");
    const build = await k.list.decideBuildMode(buildModeRequest, context(), () => ({
      buildMode: "inline",
      reason: "rules",
    }));
    expect(build.ok && [build.value.entry, build.value.failedEntries.length]).toEqual(["rules", 3]);

    // scoring: unavailable, still recorded
    for (const id of ["A", "B", "C"]) k.deciders[id]!.failNext("scoring", "timeout");
    const scoring = await k.list.scoreModel(scoringRequest, context());
    expect(!scoring.ok && scoring.error.code).toBe("unavailable");

    // effort: answered once
    k.deciders["A"]!.answerNext("effort", { effort: "high", reason: "r", probabilities: P });
    k.deciders["B"]!.answerNext("effort", { effort: "high", reason: "r", probabilities: P });
    k.deciders["C"]!.answerNext("effort", { effort: "high", reason: "r", probabilities: P });
    const first = await k.list.decideEffort(effortReq, context());
    expect(first.ok && first.value.source).toBe("decider");

    const decisions = await k.list.listDecisions(CHANGE);
    expect(decisions.map((d) => d.kind)).toEqual([
      "session",
      "session",
      "session",
      "build-mode",
      "scoring",
      "effort",
    ]);
    expect(k.bus.published).toHaveLength(6);
    expect(k.tracer.spans.map((s) => s.name)).toContain("deciders.scoring");

    // restart: new service on the same store
    const again = await buildKit({ store, ids });
    const repeated = await again.list.decideEffort(effortReq, context());
    expect(repeated.ok && repeated.value.recordId).toBe(first.ok ? first.value.recordId : "");
    expect(repeated.ok && repeated.value.entry).toBe(first.ok ? first.value.entry : "");
  });

  test("after a restart the round-robin cursor starts at the first entry again", async () => {
    const store = await open();
    const one = await buildKit({ store, ids });
    await one.list.setStrategy("round-robin");
    for (const id of ["A", "B", "C"]) one.deciders[id]!.answerNext("session", sessionAnswer);
    await one.list.decideSession(sessionRequest(), context(), rules);
    for (const id of ["A", "B", "C"]) one.deciders[id]!.answerNext("session", sessionAnswer);
    const second = await one.list.decideSession(sessionRequest(), context(), rules);
    expect(second.ok && second.value.entry).toBe("B");

    const two = await buildKit({ store, ids });
    for (const id of ["A", "B", "C"]) two.deciders[id]!.answerNext("session", sessionAnswer);
    const restarted = await two.list.decideSession(sessionRequest(), context(), rules);
    expect(restarted.ok && restarted.value.entry).toBe("A");
  });
});
