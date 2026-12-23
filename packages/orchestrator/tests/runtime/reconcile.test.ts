import { afterEach, describe, expect, test } from "bun:test";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/chord/context";
import { routingAttempt } from "../../src/domain/attempt.ts";
import { RUN_FAILED_REASON, runFailedText } from "../../src/domain/texts.ts";
import { seedRouted, storeUser } from "../testing/seed-history.ts";
import { P1, setupOrchestrator } from "../testing/testbed.ts";
import { setupRuntime, type RuntimeKit } from "../testing/runtime-kit.ts";
import { routeOrphans } from "../../src/runtime/reconcile.ts";
import { unroutedOf } from "../../src/runtime/run-entries.ts";

const must = <T>(r: { ok: true; value: T } | { ok: false; error: { code: string } }): T => {
  if (!r.ok) throw new Error(`unexpected ${r.error.code}`);
  return r.value;
};

let kit: RuntimeKit | undefined;
afterEach(async () => {
  await kit?.dispose();
  kit = undefined;
});

describe("unrouted check", () => {
  test("Unrouted check in fixed queries", async () => {
    const countWith = async (n: number) => {
      const s = await setupOrchestrator();
      const messages = await seedRouted(s, P1, n, { submitted: true });
      const handed = messages.filter((_, i) => i % 3 === 0);
      for (const m of handed) await s.chat.markHandedBack(P1, m.id, 2, s.clock.now(), "r");
      s.storeQueries.reset();
      const unrouted = await unroutedOf(
        s.deps,
        P1,
        messages.map((m) => m.id),
      );
      const count = s.storeQueries.count;
      expect(unrouted).toEqual(handed.map((m) => m.id));
      await s.dispose();
      return count;
    };
    expect(await countWith(20)).toBe(await countWith(1));
  });
});

describe("orphan pass", () => {
  test("Orphan pass cost does not grow with routed history", async () => {
    const run = async (n: number) => {
      kit = await setupRuntime();
      const k = kit;
      await seedRouted(k, P1, n, { submitted: true });
      const orphan = await storeUser(k, P1, "orphan");
      await k.chat.markSubmitted(P1, orphan.id, 1);
      const conversation = await k.runtime.conversationFor(P1);
      await conversation.waitForIdle(ctx);
      k.storeQueries.reset();
      const routed = await routeOrphans(
        { ...k.deps, harness: k.runtime.harness, runWatch: noWatch, service: k.linked },
        { id: conversation.id, projectId: P1 },
      );
      const count = k.storeQueries.count;
      expect(routed).toBe(1);
      const record = await k.routing.get(P1, orphan.id);
      expect(record.ok && record.value.reason).toBe(RUN_FAILED_REASON);
      const texts = (await k.chat.page(P1, { limit: 5 }))
        .filter((m) => m.author === "orchestrator")
        .map((m) => m.text);
      expect(texts).toEqual([runFailedText]);
      await k.dispose();
      kit = undefined;
      return count;
    };
    const one = await run(1);
    expect(await run(1000)).toBe(one);
  });

  test("Orphan pass crosses pages", async () => {
    kit = await setupRuntime();
    const k = kit;
    const orphans: string[] = [];
    const routedIds: string[] = [];
    for (let i = 0; i < 250; i += 1) {
      const m = await storeUser(k, P1, `orphan${i}`);
      await k.chat.markSubmitted(P1, m.id, 1);
      orphans.push(m.id);
      if (i % 5 === 0) {
        const routed = await storeUser(k, P1, `routed${i}`);
        const record = must(
          await k.routing.record({
            projectId: P1,
            messageId: routed.id,
            routing: { decision: "reply" },
            reason: "seed",
            evidence: [routed.text],
          }),
        );
        await k.chat.markRouted(P1, [{ id: routed.id, attempt: routingAttempt(record) }]);
        await k.chat.markSubmitted(P1, routed.id, 1);
        routedIds.push(routed.id);
      }
    }
    const conversation = await k.runtime.conversationFor(P1);
    await conversation.waitForIdle(ctx);
    const routed = await routeOrphans(
      { ...k.deps, harness: k.runtime.harness, runWatch: noWatch, service: k.linked },
      { id: conversation.id, projectId: P1 },
    );
    expect(routed).toBe(250);
    for (const id of orphans) {
      const record = await k.routing.get(P1, id);
      expect(record.ok && record.value.routing.decision).toBe("reply");
      expect(record.ok && record.value.reason).toBe(RUN_FAILED_REASON);
    }
    for (const id of routedIds) {
      const record = await k.routing.get(P1, id);
      expect(record.ok && record.value.reason).toBe("seed");
    }
    const texts = (await k.chat.page(P1, { limit: 500 }))
      .filter((m) => m.author === "orchestrator")
      .map((m) => m.text);
    expect(texts).toEqual([runFailedText]);
  });
});

const noWatch = {
  watch: async () => undefined,
  drain: async () => undefined,
  close: async () => undefined,
  handleFailure: async () => undefined,
};
