import { afterEach, describe, expect, test } from "bun:test";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/chord/context";
import type { AssistantMessage, Message } from "@earendil-works/pi-ai";
import {
  fauxAssistantMessage,
  fauxToolCall,
  type FauxResponseStep,
} from "@earendil-works/pi-ai/providers/faux";
import { CompactionEntry, LiveDoc, type Conversation } from "@earendil-works/pi-durable";
import { estimateTokens } from "../../src/domain/context-budget.ts";
import { orchestratorPrompt } from "../../src/runtime/prompt.ts";
import { messageText, promptText } from "../testing/faux-model-source.ts";
import { ROUTER_1, setupRuntime, type RuntimeKit } from "../testing/runtime-kit.ts";
import { seedRouted } from "../testing/seed-history.ts";
import { P1 } from "../testing/testbed.ts";

let kit: RuntimeKit | undefined;
afterEach(async () => {
  await kit?.dispose();
  kit = undefined;
});

const WINDOW = 32_000;
/** A maximum output of 4 000 keeps 5 600 tokens for the answer of an ASCII run. */
const SMALL = { id: ROUTER_1, contextWindow: WINDOW, maxTokens: 4000 };
const SMALL_BLOCKING = WINDOW - 5600;
/** The answer room is at most 40 % of the window. */
const WIDE_OUTPUT = { id: ROUTER_1, contextWindow: WINDOW, maxTokens: WINDOW };
const WIDE_BLOCKING = WINDOW * 0.6;

const MODEL_REASON = "routed by the model";

const searches = () => [
  fauxToolCall("search_project", { query: "a" }),
  fauxToolCall("search_project", { query: "b" }),
];
const bigRound = (): AssistantMessage =>
  fauxAssistantMessage(searches(), { stopReason: "toolUse" });

const routeCall = (messageId: string) =>
  fauxToolCall("route_message", {
    messageId,
    decision: "reply",
    reason: MODEL_REASON,
    evidence: ["start"],
  });
const route = (messageId: string): AssistantMessage =>
  fauxAssistantMessage(routeCall(messageId), { stopReason: "toolUse" });

async function start(
  model: typeof SMALL,
  found: string,
  script: readonly FauxResponseStep[] = [],
): Promise<RuntimeKit> {
  kit = await setupRuntime({ models: [model], script, found: () => found });
  return kit;
}

async function idle(k: RuntimeKit): Promise<Conversation> {
  const c = await k.runtime.conversationFor(P1);
  await c.waitForIdle(ctx);
  await k.runtime.settled();
  return c;
}

/** Waits for the run and checks that it ended with an answer. */
async function answered(k: RuntimeKit): Promise<Conversation> {
  const c = await idle(k);
  expect((await k.runtime.harness.snapshot(LiveDoc, c.id, ctx))?.runFailure).toBeUndefined();
  return c;
}

const largest = (sizes: readonly number[]): number => Math.max(...sizes);

async function compactions(c: Conversation): Promise<number> {
  const page = await c.entries({ order: "ascending" }, 5000, undefined, ctx);
  return page.items.filter((e) => CompactionEntry.is(e)).length;
}

async function expectRoutedByModel(k: RuntimeKit, ids: readonly string[]): Promise<void> {
  const records = await k.routing.list(P1, ids);
  expect(
    records.filter((r) => r?.reason === MODEL_REASON && r.redirects.length === 0),
  ).toHaveLength(ids.length);
}

describe("size of a request", () => {
  test("the system part is at most 12 % of 32 000 tokens", async () => {
    const k = await start(SMALL, "", [fauxAssistantMessage("ok")]);
    await k.wake(P1, "hello");
    const system = k.requestAfter(0).filter((m) => m.role === "system");
    const size = system.reduce((sum, m) => sum + estimateTokens(messageText(m)), 0);
    const { role, skill } = orchestratorPrompt();
    expect(system.map(messageText).join("\n")).toContain(role);
    expect(system.map(messageText).join("\n")).toContain(skill);
    expect(size).toBeLessThanOrEqual(WINDOW * 0.12);
  });

  test("Small model through a long history", async () => {
    const count = 1000;
    const k = await start(WIDE_OUTPUT, "r".repeat(50_000));
    const ids: string[] = [];
    for (let i = 0; i < count; i += 1) {
      const message = await k.post(`start ${i} ${"x".repeat(1990)}`, `k${i}`);
      k.model.faux.setResponses([bigRound(), route(message.id), fauxAssistantMessage("ok")]);
      ids.push(message.id);
      await answered(k);
    }
    expect(k.model.requests.sizes).toHaveLength(3 * count);
    expect(largest(k.model.requests.sizes)).toBeLessThanOrEqual(WIDE_BLOCKING);
    await expectRoutedByModel(k, ids);
  }, 120_000);

  test("Backlog after the model was unavailable", async () => {
    const k = await start(WIDE_OUTPUT, "r".repeat(50_000));
    k.model.unavailable("no-credential");
    const ids: string[] = [];
    for (let i = 0; i < 20; i += 1) {
      ids.push((await k.post(`start ${i} ${"x".repeat(19_980)}`, `k${i}`)).id);
    }
    const routed = new Set<string>();
    /** Reads much and routes a message the request still holds, in one round: a run has 20 rounds. */
    const respond = ({ messages }: { messages: readonly Message[] }): AssistantMessage => {
      const held = [...promptText(messages).matchAll(/User message (msg-\d+):/g)].map((m) => m[1]);
      const next = held.find((id) => id !== undefined && !routed.has(id));
      if (next === undefined) return fauxAssistantMessage("ok");
      routed.add(next);
      return fauxAssistantMessage([...searches(), routeCall(next)], { stopReason: "toolUse" });
    };
    k.model.faux.setResponses(Array.from({ length: 100 }, () => respond));
    k.model.unavailable(undefined);
    await k.linked.start();
    const c = await idle(k);
    expect(await compactions(c)).toBeGreaterThan(1);
    expect(largest(k.model.requests.sizes)).toBeLessThanOrEqual(WIDE_BLOCKING);
    const asked = k.model.requests.recent.map((r) => r.map(messageText).join("\n"));
    expect(asked).toHaveLength(k.model.requests.sizes.length);
    expect(asked.filter((r) => r.includes("context summarization assistant"))).toEqual([]);
    // One message per round takes all 20 rounds a run has, so it ends there and not with an answer.
    const live = await k.runtime.harness.snapshot(LiveDoc, c.id, ctx);
    expect(live?.runFailure?.reason).toBe("turn_limit");
    await expectRoutedByModel(k, ids);
  });

  test("History that is not English", async () => {
    const k = await start(SMALL, "中".repeat(50_000));
    await seedRouted(k, P1, 1000, { submitted: true, text: "中".repeat(2000) });
    k.model.faux.setResponses([
      ...Array.from({ length: 6 }, bigRound),
      fauxAssistantMessage("好"),
      fauxAssistantMessage("好"),
    ]);
    await k.post("中".repeat(2000), "k1");
    const c = await answered(k);
    expect(await compactions(c)).toBeGreaterThan(0);
    expect(k.model.requests.sizes.length).toBeGreaterThanOrEqual(7);
    expect(largest(k.model.requests.sizes)).toBeLessThanOrEqual(WINDOW);
  });

  test("Maximum output as large as the window", async () => {
    const window = 131_072;
    const model = { id: ROUTER_1, contextWindow: window, maxTokens: window };
    const k = await start(model, "r".repeat(50_000));
    const { id } = await k.post("start", "k1");
    k.model.faux.setResponses([bigRound(), route(id), fauxAssistantMessage("ok")]);
    const agent = await (await answered(k)).agent(ctx);
    expect(agent.compaction?.reserveTokens).toBe(Math.floor(window * 0.4));
    expect(agent.compaction?.keepRecentTokens).toBe(Math.round(window * 0.15));
    await expectRoutedByModel(k, [id]);
  });
});

describe("request size over a long history", () => {
  test("One and one thousand messages", async () => {
    const k = await start(SMALL, "r".repeat(50_000));
    const text = "x".repeat(2000);
    const firstRequests: number[] = [];
    let stored = 0;
    for (const total of [1, 1000, 2000]) {
      await seedRouted(k, P1, total - stored, { submitted: true, from: stored, text });
      stored = total;
      const before = k.model.requests.sizes.length;
      k.model.faux.setResponses([
        bigRound(),
        fauxAssistantMessage("ok"),
        fauxAssistantMessage("ok"),
      ]);
      await k.post(text, `wake-${total}`);
      await answered(k);
      firstRequests.push(k.model.requests.sizes[before] ?? 0);
    }
    expect(largest(k.model.requests.sizes)).toBeLessThanOrEqual(SMALL_BLOCKING);
    const [, thousand = 0, twoThousand = 0] = firstRequests;
    expect(thousand).toBeGreaterThan(0);
    expect(Math.abs(twoThousand - thousand)).toBeLessThan(thousand * 0.01);
  });
});
