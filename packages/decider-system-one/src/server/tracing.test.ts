import { describe, expect, test } from "bun:test";
import type { EffortDecisionRequest } from "@livespec/contracts";
import {
  buildKit,
  buildModeRequest,
  context,
  SESSION,
  ref,
  scoringRequest,
  sessionAnswer,
  sessionRequest,
} from "../testing/service-kit.ts";

const effortRequest: EffortDecisionRequest = {
  requestId: "req-e",
  sessionId: SESSION,
  currentEffort: "medium",
  offeredEfforts: ["low"],
  context: "",
};
const rules = () => ({ model: ref("m2"), effort: "low" as const, reason: "rules" });

describe("tracing and logs", () => {
  test("session span names the answering entry", async () => {
    const k = await buildKit({ entryIds: ["A", "B"] });
    k.decider("A").stallNext("session");
    k.decider("B").answerNext("session", sessionAnswer);
    await k.list.decideSession(sessionRequest(), context(), rules);
    const spans = k.tracer.spans.filter((s) => s.name === "deciders.session");
    expect(spans).toHaveLength(1);
    expect(spans[0]?.attributes["decider.entry"]).toBe("B");
  });

  test("a failed scoring has error.code unavailable on its span", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    k.decider("A").stallNext("scoring");
    await k.list.scoreModel(scoringRequest, context());
    const span = k.tracer.spans.find((s) => s.name === "deciders.scoring");
    expect(span?.attributes["error.code"]).toBe("unavailable");
  });

  test("spans exist for effort and build-mode", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    k.decider("A").failNext("buildMode", "unavailable");
    await k.list.decideBuildMode(buildModeRequest, context(), () => ({
      buildMode: "inline",
      reason: "r",
    }));
    await k.list.decideEffort(effortRequest, context());
    expect(k.tracer.spans.map((s) => s.name)).toEqual(["deciders.build-mode", "deciders.effort"]);
  });

  test("logs hold entry ids and outcomes only", async () => {
    const k = await buildKit({ entryIds: ["A", "B"] });
    k.decider("A").failNext("session", "unavailable");
    k.decider("B").answerNext("session", sessionAnswer);
    await k.list.decideSession(
      sessionRequest({ requestId: "secret-request-body" }),
      context(),
      rules,
    );
    expect(k.logger.lines.map((l) => l.fields)).toEqual([
      { kind: "session", entry: "A", outcome: "unavailable" },
      { kind: "session", entry: "B", outcome: "ok" },
    ]);
    expect(JSON.stringify(k.logger.lines)).not.toContain("secret");
  });
});
