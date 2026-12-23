import { afterEach, describe, expect, test } from "bun:test";
import { domainError, err } from "@livespec/contracts";
import { createOrchestratorService } from "../../src/server/orchestrator-service.ts";
import { P1, setupOrchestrator, type OrchestratorTestbed } from "../testing/testbed.ts";
import { forward } from "../../src/server/forward.ts";

let current: OrchestratorTestbed | undefined;
const setup = async () => (current = await setupOrchestrator());
afterEach(() => current?.dispose());

const must = <T>(r: { ok: true; value: T } | { ok: false; error: { code: string } }): T => {
  if (!r.ok) throw new Error(`unexpected ${r.error.code}`);
  return r.value;
};
const code = (r: { ok: boolean; error?: { code: string } }) => (r.ok ? "ok" : r.error?.code);

describe("routing fallback", () => {
  test("An unrouted message is recorded reply", async () => {
    const s = await setup();
    const m = must(await s.service.postUserMessage({ projectId: P1, text: "hello", key: "k1" }));
    const r = must(await s.service.routeFallback(P1, m.id, "not routed by the orchestrator"));
    expect(r).toMatchObject({
      routing: { decision: "reply" },
      reason: "not routed by the orchestrator",
      evidence: ["hello"],
    });
  });

  test("Evidence is the whole text, as for thread replies", async () => {
    const s = await setup();
    const m = must(
      await s.service.postUserMessage({ projectId: P1, text: "é".repeat(900), key: "k1" }),
    );
    const r = must(await s.service.routeFallback(P1, m.id, "orchestrator run failed"));
    expect(r.evidence).toEqual(["é".repeat(900)]);
  });

  test("A handed-back message gets a reply redirect that clears the mark", async () => {
    const s = await setup();
    const c1 = s.changes.add({ id: "c1", projectId: P1, stage: "started", mainSession: "s1" });
    const m = must(await s.service.postUserMessage({ projectId: P1, text: "hello", key: "k1" }));
    const f = must(
      await forward(s.deps, m, c1, { reason: "r", evidence: ["hello"], mode: "record" }),
    );
    must(
      await s.routing.record({
        projectId: P1,
        messageId: m.id,
        routing: { decision: "attach", changeId: c1, inputId: f.inputId },
        reason: "r",
        evidence: ["hello"],
      }),
    );
    must(await s.service.handBack(P1, m.id, "needs a new change"));
    const r = must(await s.service.routeFallback(P1, m.id, "not routed by the orchestrator"));
    expect(r.redirects.map((x) => x.decision)).toEqual(["reply"]);
    expect(r.current).toEqual({ decision: "reply" });
    expect(await s.chat.isHandedBack(P1, m.id, 3)).toBe(false);
  });

  test("A message already routed and not handed back is returned unchanged", async () => {
    const s = await setup();
    const m = must(await s.service.postUserMessage({ projectId: P1, text: "hello", key: "k1" }));
    const first = must(await s.service.routeFallback(P1, m.id, "a"));
    expect(must(await s.service.routeFallback(P1, m.id, "b"))).toEqual(first);
  });

  test("Unknown and orchestrator messages are refused", async () => {
    const s = await setup();
    const o = must(await s.service.postOrchestratorMessage({ projectId: P1, text: "x", key: "o" }));
    expect(code(await s.service.routeFallback(P1, "msg-9", "a"))).toBe("message-not-found");
    expect(code(await s.service.routeFallback(P1, o.id, "a"))).toBe("message-not-found");
  });
});

describe("routing fallback when the routing log fails", () => {
  test("A store failure writes no reply record", async () => {
    const s = await setup();
    const m = must(await s.service.postUserMessage({ projectId: P1, text: "hello", key: "k1" }));
    const down = createOrchestratorService({
      ...s.deps,
      routing: { ...s.deps.routing, get: async () => err(domainError("store-failed", "down")) },
    });
    expect(code(await down.routeFallback(P1, m.id, "r"))).toBe("store-failed");
    expect(code(await s.routing.get(P1, m.id))).toBe("routing-not-found");
  });
});

describe("routing fallback and named issues", () => {
  test("a fallback reply redirect keeps the named issues and a closed change's link", async () => {
    for (const stage of ["started", "closed"] as const) {
      const s = await setup();
      const c1 = s.changes.add({ id: "c1", projectId: P1, stage: "started", mainSession: "s1" });
      const m = must(await s.service.postUserMessage({ projectId: P1, text: "hello", key: "k1" }));
      must(
        await s.routing.record({
          projectId: P1,
          messageId: m.id,
          routing: { decision: "attach", changeId: c1, issues: [12] },
          reason: "r",
          evidence: ["hello"],
        }),
      );
      must(await s.service.handBack(P1, m.id, "no"));
      s.changes.add({ id: "c1", projectId: P1, stage });
      const r = must(await s.service.routeFallback(P1, m.id, "not routed by the orchestrator"));
      expect(r.current).toEqual({ decision: "reply", issues: [12] });
      expect([...(await s.routing.changeIssues(P1)).keys()]).toEqual(
        stage === "closed" ? [c1] : [],
      );
      await s.dispose();
      current = undefined;
    }
  });
});
