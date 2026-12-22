import { afterEach, describe, expect, test } from "bun:test";
import { idOf, type EventOf } from "@livespec/contracts";
import { P1, setupOrchestrator, type OrchestratorTestbed } from "../testing/testbed.ts";
import { createOrchestratorService } from "../../src/server/orchestrator-service.ts";
import { subscribeOrchestratorEvents } from "../../src/server/subscribe-events.ts";

let current: OrchestratorTestbed | undefined;
let unsubscribe: (() => void) | undefined;
afterEach(async () => {
  unsubscribe?.();
  await current?.dispose();
});

const merged = (id: string): EventOf<"change.merged"> => ({
  id: idOf("event", id),
  type: "change.merged",
  occurredAt: new Date(0),
  projectId: P1,
  payload: { changeId: idOf("change", "c1"), sha: "abc" },
});

/** A conversation whose relay fails `failures` times, then works. */
function flaky(s: OrchestratorTestbed, failures: number) {
  let left = failures;
  return {
    ...s.conversation,
    relay: async (...args: Parameters<typeof s.conversation.relay>) => {
      if (left > 0) {
        left -= 1;
        throw new Error("conversation closed");
      }
      return s.conversation.relay(...args);
    },
  };
}

describe("event delivery", () => {
  test("A relay that fails once is delivered at the next start", async () => {
    const s = (current = await setupOrchestrator());
    const conversation = flaky(s, 1);
    unsubscribe = subscribeOrchestratorEvents(s.bus, {
      chat: s.chat,
      conversation,
      logger: s.logger,
    });
    await s.bus.publish([merged("e1")]);
    expect(s.conversation.relays).toEqual([]);
    expect((await s.chat.undelivered()).map((u) => u.eventId)).toEqual(["e1"]);
    expect(s.logger.logs.some((l) => l.level === "error")).toBe(true);

    await createService(s, conversation).start();
    expect(s.conversation.relays.map((r) => r.relay.requestId)).toEqual(["relay:e1"]);
    expect(await s.chat.undelivered()).toEqual([]);
    await createService(s, conversation).start();
    expect(s.conversation.relays).toHaveLength(1);
  });

  test("A later successful delivery redelivers the earlier failure first", async () => {
    const s = (current = await setupOrchestrator());
    const conversation = flaky(s, 1);
    unsubscribe = subscribeOrchestratorEvents(s.bus, {
      chat: s.chat,
      conversation,
      logger: s.logger,
    });
    await s.bus.publish([merged("e1")]);
    await s.bus.publish([merged("e2")]);
    expect(s.conversation.relays.map((r) => r.relay.requestId)).toEqual(["relay:e2", "relay:e1"]);
    expect(await s.chat.undelivered()).toEqual([]);
  });

  test("A poison row is dropped after five failed redeliveries; later rows still go out", async () => {
    const s = (current = await setupOrchestrator());
    const poison = { ...s.conversation, relay: async () => Promise.reject(new Error("closed")) };
    unsubscribe = subscribeOrchestratorEvents(s.bus, {
      chat: s.chat,
      conversation: poison,
      logger: s.logger,
    });
    await s.bus.publish([merged("e1")]);
    unsubscribe();
    const failing = {
      ...s.conversation,
      relay: async (...args: Parameters<typeof s.conversation.relay>) =>
        args[1].requestId === "relay:e1"
          ? Promise.reject(new Error("closed"))
          : s.conversation.relay(...args),
    };
    unsubscribe = subscribeOrchestratorEvents(s.bus, {
      chat: s.chat,
      conversation: failing,
      logger: s.logger,
    });
    // A good row queued behind the poison one waits until the poison one is dropped.
    await s.chat.rememberUndelivered(
      P1,
      "behind",
      JSON.stringify({
        kind: "relay",
        relay: {
          requestId: "relay:behind",
          text: "t",
          notice: { eventId: "behind", type: "change.merged", ids: {} },
        },
      }),
    );
    for (let i = 1; i <= 5; i++) await s.bus.publish([merged(`ok${i}`)]);
    expect(s.conversation.relays.map((r) => r.relay.requestId)).not.toContain("relay:behind");
    // e1 failed at publish, then five redeliveries; it is dropped after the fifth.
    expect((await s.chat.undelivered()).map((u) => u.eventId)).toEqual(["behind"]);
    expect(s.conversation.relays.map((r) => r.relay.requestId)).not.toContain("relay:e1");
    await s.bus.publish([merged("late")]);
    expect(s.conversation.relays.map((r) => r.relay.requestId)).toContain("relay:behind");
    expect(s.conversation.relays.map((r) => r.relay.requestId)).toContain("relay:late");
  });

  test("Concurrent deliveries run one redelivery", async () => {
    const s = (current = await setupOrchestrator());
    await s.chat.rememberUndelivered(
      P1,
      "old",
      JSON.stringify({
        kind: "relay",
        relay: {
          requestId: "relay:old",
          text: "t",
          notice: { eventId: "old", type: "change.merged", ids: {} },
        },
      }),
    );
    unsubscribe = subscribeOrchestratorEvents(s.bus, {
      chat: s.chat,
      conversation: s.conversation,
      logger: s.logger,
    });
    await s.bus.publish([merged("a"), merged("b")]);
    expect(s.conversation.relays.filter((r) => r.relay.requestId === "relay:old")).toHaveLength(1);
  });

  test("The log of a failed delivery carries ids only", async () => {
    const s = (current = await setupOrchestrator());
    const conversation = {
      ...s.conversation,
      relay: async () => {
        throw new Error("secret detail");
      },
    };
    unsubscribe = subscribeOrchestratorEvents(s.bus, {
      chat: s.chat,
      conversation,
      logger: s.logger,
    });
    await s.bus.publish([merged("e1")]);
    expect(JSON.stringify(s.logger.logs)).not.toContain("secret");
  });
});

function createService(s: OrchestratorTestbed, conversation: OrchestratorTestbed["conversation"]) {
  return createOrchestratorService({ ...s.deps, conversation });
}
