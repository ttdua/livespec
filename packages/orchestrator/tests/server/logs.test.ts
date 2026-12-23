import { afterEach, describe, expect, test } from "bun:test";
import { P1, setupOrchestrator, type OrchestratorTestbed } from "../testing/testbed.ts";
import { forward } from "../../src/server/forward.ts";

let current: OrchestratorTestbed | undefined;
afterEach(() => current?.dispose());

const must = <T>(r: { ok: true; value: T } | { ok: false; error: { code: string } }): T => {
  if (!r.ok) throw new Error(`unexpected ${r.error.code}`);
  return r.value;
};

describe("logs", () => {
  test("Logs carry no text", async () => {
    const s = (current = await setupOrchestrator());
    // a conversation that fails, so the submit failure path logs
    const failing = {
      ...s.deps,
      conversation: {
        ...s.conversation,
        submitMessage: async () => {
          throw new Error("secret plan leaked by the adapter");
        },
      },
    };
    const { createOrchestratorService } = await import("../../src/server/orchestrator-service.ts");
    const service = createOrchestratorService(failing);
    const c1 = s.changes.add({ id: "c1", projectId: P1, stage: "started", mainSession: "s1" });
    const m = must(
      await service.postUserMessage({ projectId: P1, text: "secret plan", key: "k1" }),
    );
    const f = must(
      await forward(s.deps, m, c1, {
        reason: "secret reason",
        evidence: ["secret plan"],
        mode: "record",
      }),
    );
    must(
      await s.routing.record({
        projectId: P1,
        messageId: m.id,
        routing: { decision: "attach", changeId: c1, inputId: f.inputId },
        reason: "secret reason",
        evidence: ["secret plan"],
      }),
    );
    must(await service.handBack(P1, m.id, "secret reason"));
    must(await service.routeFallback(P1, m.id, "secret reason"));
    await service.start();
    expect(s.logger.logs.length).toBeGreaterThan(0);
    expect(JSON.stringify(s.logger.logs)).not.toContain("secret");
  });

  test("Redirect logs carry no text", async () => {
    const s = (current = await setupOrchestrator());
    const failing = {
      ...s.deps,
      conversation: {
        ...s.conversation,
        submitMessage: async () => {
          throw new Error("secret plan leaked by the adapter");
        },
      },
    };
    const { createOrchestratorService } = await import("../../src/server/orchestrator-service.ts");
    const service = createOrchestratorService(failing);
    const m = must(
      await service.postUserMessage({ projectId: P1, text: "secret plan", key: "k1" }),
    );
    must(await service.routeFallback(P1, m.id, "r"));
    must(await service.redirectMessage(P1, m.id, { decision: "shape", title: "Plan" }));
    must(await service.redirectMessage(P1, m.id, { decision: "reply" }));
    expect(s.logger.logs.length).toBeGreaterThan(0);
    expect(JSON.stringify(s.logger.logs)).not.toContain("secret");
  });
});
