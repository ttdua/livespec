import { afterEach, describe, expect, test } from "bun:test";
import { idOf, type EventOf } from "@livespec/contracts";
import { P1, setupOrchestrator, type OrchestratorTestbed } from "../testing/testbed.ts";
import { createOrchestratorService } from "./orchestrator-service.ts";
import { subscribeOrchestratorEvents } from "./subscribe-events.ts";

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
