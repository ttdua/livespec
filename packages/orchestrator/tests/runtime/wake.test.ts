import { afterEach, describe, expect, test } from "bun:test";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/chord/context";
import {
  fauxAssistantMessage,
  fauxToolCall,
  type FauxResponseStep,
} from "@earendil-works/pi-ai/providers/faux";
import type { Conversation, EntryRecord } from "@earendil-works/pi-durable";
import { idOf, type ProjectId } from "@livespec/contracts";
import { chatRequestId } from "../../src/domain/attempt.ts";
import { estimateTokens } from "../../src/domain/context-budget.ts";
import { unavailableText } from "../../src/domain/texts.ts";
import { P1, P2 } from "../testing/testbed.ts";
import { ROUTER_1, ROUTER_2, setupRuntime, type RuntimeKit } from "../testing/runtime-kit.ts";
import { unavailableModelSource } from "../../src/runtime/model-source.ts";
import { CHAT_USER_ENTRY, chatInputContent, createWake } from "../../src/runtime/wake.ts";

let kit: RuntimeKit | undefined;
afterEach(async () => {
  await kit?.dispose();
  kit = undefined;
});

const answers = (n: number): FauxResponseStep[] =>
  Array.from({ length: n }, () => fauxAssistantMessage("ok"));

const model = (modelId: string) => ({ agentId: idOf("agent", "pi-ai"), modelId });

async function conversationOf(k: RuntimeKit, p: ProjectId = P1): Promise<Conversation> {
  const c = await k.runtime.conversationFor(p);
  await c.waitForIdle(ctx);
  return c;
}

async function entries(c: Conversation): Promise<readonly EntryRecord[]> {
  return (await c.entries({ order: "ascending" }, 200, undefined, ctx)).items;
}

/** The text of an input entry's user message. */
function inputText(entry: EntryRecord | undefined): string {
  const message = entry?.model?.[0];
  return message?.role === "user" && typeof message.content === "string" ? message.content : "";
}

async function chatUserData(c: Conversation): Promise<unknown[]> {
  return (await entries(c)).filter((e) => e.kind === CHAT_USER_ENTRY).map((e) => e.data);
}

async function orchestratorTexts(k: RuntimeKit, p: ProjectId = P1): Promise<string[]> {
  const page = await k.chat.page(p, { limit: 50 });
  return page.filter((m) => m.author === "orchestrator").map((m) => m.text);
}

describe("model and effort", () => {
  test("Model and effort are configured", async () => {
    kit = await setupRuntime({ script: answers(1) });
    await kit.post("hello", "k1");
    const agent = await (await conversationOf(kit)).agent(ctx);
    expect(agent.model).toEqual({ provider: "faux", modelId: ROUTER_1 });
    expect(agent.thinkingLevel).toBe("low");
    expect(agent.maxTurns).toBe(20);
  });

  test("Two projects with different models", async () => {
    kit = await setupRuntime({ script: answers(2) });
    kit.projects.add(P2, undefined, model(ROUTER_2));
    await kit.post("one", "k1", P1);
    await kit.post("two", "k2", P2);
    const first = await (await conversationOf(kit, P1)).agent(ctx);
    const second = await (await conversationOf(kit, P2)).agent(ctx);
    expect(first.model?.modelId).toBe(ROUTER_1);
    expect(second.model?.modelId).toBe(ROUTER_2);
  });

  test("Model change applies at the next wake", async () => {
    kit = await setupRuntime({ script: answers(2) });
    await kit.post("first", "k1");
    await conversationOf(kit);
    kit.projects.add(P1, undefined, model(ROUTER_2));
    await kit.post("second", "k2");
    const agent = await (await conversationOf(kit)).agent(ctx);
    expect(agent.model?.modelId).toBe(ROUTER_2);
  });

  test("Removed project", async () => {
    kit = await setupRuntime({ script: answers(1) });
    kit.projects.remove(P1);
    const posted = await kit.post("hello", "k1");
    expect(await kit.chat.conversationOf(P1)).toBeUndefined();
    expect(await orchestratorTexts(kit)).toEqual([]);
    expect((await kit.chat.pendingSubmissions(P1)).map((s) => s.message.id)).toEqual([posted.id]);
  });
});

describe("waking on user messages", () => {
  test("Idle conversation starts a run", async () => {
    kit = await setupRuntime({ script: answers(2) });
    const posted = await kit.post("Please look at @[c1](ref:chg/c1@1)", "k1");
    const c = await conversationOf(kit);
    const list = await entries(c);
    const input = list.find((e) => e.kind === CHAT_USER_ENTRY);
    expect(input?.data).toEqual({ messageId: posted.id, attempt: 1 });
    const content = inputText(input);
    expect(content).toBe(chatInputContent(posted));
    expect(content).toContain(posted.id);
    expect(content).toContain("ref:chg/c1@1");
    expect(list.at(-1)?.model?.[0]?.role).toBe("assistant");
    const record = await c.commit(
      (tx) => tx.submissionByRequest(c.id, chatRequestId(P1, posted.id, 1)),
      ctx,
    );
    expect(record?.status).toBe("done");
    expect(await kit.chat.pendingSubmissions(P1)).toEqual([]);
  });

  test("Busy conversation takes the message at the next round", async () => {
    kit = await setupRuntime();
    const k = kit;
    let second = "";
    k.model.faux.setResponses([
      async () => {
        second = (await k.post("second", "k2")).id;
        return fauxAssistantMessage(fauxToolCall("get_status", {}), { stopReason: "toolUse" });
      },
      // An answer that leaves messages unrouted gets one nudge; a second answer ends the run.
      fauxAssistantMessage("done"),
      fauxAssistantMessage("done"),
    ]);
    const first = await k.post("first", "k1");
    const c = await conversationOf(k);
    expect(await chatUserData(c)).toEqual([
      { messageId: first.id, attempt: 1 },
      { messageId: second, attempt: 1 },
    ]);
    expect(k.model.faux.state.callCount).toBe(3);
    const records = await c.commit(
      async (tx) => [
        await tx.submissionByRequest(c.id, chatRequestId(P1, first.id, 1)),
        await tx.submissionByRequest(c.id, chatRequestId(P1, second, 1)),
      ],
      ctx,
    );
    expect(records.map((r) => r?.status)).toEqual(["done", "done"]);
    expect(records[0]?.status === "done" && records[0].answer).toBe(
      records[1]?.status === "done" ? records[1].answer : undefined,
    );
  });

  test("Pending message after a restart", async () => {
    kit = await setupRuntime({ script: answers(1) });
    kit.unlink();
    const posted = await kit.post("while stopped", "k1");
    expect(await kit.chat.conversationOf(P1)).toBeUndefined();
    await kit.reopen();
    await kit.linked.start();
    await kit.linked.start();
    const c = await conversationOf(kit);
    expect(await chatUserData(c)).toEqual([{ messageId: posted.id, attempt: 1 }]);
    expect(await kit.chat.pendingSubmissions(P1)).toEqual([]);
  });

  test("Handed-back message after a restart", async () => {
    kit = await setupRuntime({ script: answers(2) });
    const posted = await kit.post("first", "k1");
    await conversationOf(kit);
    await kit.chat.markHandedBack(P1, posted.id, 2, new Date(2000), "r");
    await kit.reopen();
    await kit.linked.start();
    const c = await conversationOf(kit);
    expect(await chatUserData(c)).toEqual([
      { messageId: posted.id, attempt: 1 },
      { messageId: posted.id, attempt: 2 },
    ]);
    expect(await kit.chat.pendingSubmissions(P1)).toEqual([]);
  });

  test("a repeated submission adds nothing", async () => {
    kit = await setupRuntime({ script: answers(1) });
    const posted = await kit.post("once", "k1");
    await conversationOf(kit);
    await kit.runtime.submitMessage(P1, posted, 1);
    const c = await conversationOf(kit);
    expect(await chatUserData(c)).toEqual([{ messageId: posted.id, attempt: 1 }]);
  });

  test("a hand-back note is part of the input", async () => {
    kit = await setupRuntime({ script: answers(1) });
    const stored = await kit.chat.insert({
      projectId: P1,
      author: "user",
      text: "fix it",
      references: [],
      widgets: [],
      key: "k1",
      at: new Date(1000),
    });
    await kit.chat.markSubmitted(P1, stored.message.id, 1);
    await kit.chat.markHandedBack(P1, stored.message.id, 2, new Date(2000), "r");
    await kit.runtime.submitMessage(P1, stored.message, 2, "not for this change");
    const c = await conversationOf(kit);
    const input = (await entries(c)).find((e) => e.kind === CHAT_USER_ENTRY);
    expect(input?.data).toEqual({ messageId: stored.message.id, attempt: 2 });
    expect(inputText(input)).toContain("not for this change");
    const record = await c.commit(
      (tx) => tx.submissionByRequest(c.id, chatRequestId(P1, stored.message.id, 2)),
      ctx,
    );
    expect(record).toBeDefined();
  });
});

describe("unavailable model", () => {
  test("Message waits for an available model", async () => {
    kit = await setupRuntime({ script: answers(5) });
    kit.model.unavailable("no-credential");
    const m1 = await kit.post("one", "k1");
    const m2 = await kit.post("two", "k2");
    expect(await kit.chat.conversationOf(P1)).toBeUndefined();
    expect(await orchestratorTexts(kit)).toEqual([unavailableText("no-credential")]);

    kit.model.unavailable(undefined);
    const m3 = await kit.post("three", "k3");
    const c = await conversationOf(kit);
    expect(await chatUserData(c)).toEqual([
      { messageId: m1.id, attempt: 1 },
      { messageId: m2.id, attempt: 1 },
      { messageId: m3.id, attempt: 1 },
    ]);
    expect(await orchestratorTexts(kit)).toEqual([unavailableText("no-credential")]);
  });

  test("Unavailable message is not repeated", async () => {
    kit = await setupRuntime({ script: answers(2) });
    kit.model.unavailable("no-credential");
    for (const key of ["k1", "k2", "k3"]) await kit.post(key, key);
    expect(await orchestratorTexts(kit)).toEqual([unavailableText("no-credential")]);
  });

  test("a new reason, or the same reason after a successful wake, is reported again", async () => {
    kit = await setupRuntime({ script: answers(5) });
    kit.model.unavailable("no-credential");
    await kit.post("one", "k1");
    kit.model.unavailable("not-in-pool");
    await kit.post("two", "k2");
    kit.model.unavailable(undefined);
    await kit.post("three", "k3");
    await conversationOf(kit);
    kit.model.unavailable("no-credential");
    await kit.post("four", "k4");
    expect((await orchestratorTexts(kit)).toReversed()).toEqual([
      unavailableText("no-credential"),
      unavailableText("not-in-pool"),
      unavailableText("no-credential"),
    ]);
  });

  test("a wake whose submit fails does not count, so the unavailable message is not posted again", async () => {
    kit = await setupRuntime({ script: answers(1) });
    const k = kit;
    k.model.unavailable("no-credential");
    const posted = await k.post("one", "k1");
    k.model.unavailable(undefined);
    const refusing = createWake({
      source: k.model.source,
      projects: k.projects,
      chat: k.chat,
      service: k.linked,
      clock: k.clock,
      logger: k.logger,
      tracer: k.tracer,
      conversations: {
        conversationFor: async (p) => {
          const real = await k.runtime.conversationFor(p);
          return new Proxy(real, {
            get: (target, name) => {
              if (name === "submit") return async () => Promise.reject(new Error("refused"));
              const value: unknown = Reflect.get(target, name);
              return typeof value === "function" ? value.bind(target) : value;
            },
          });
        },
      },
    });
    await expect(refusing.submitMessage(P1, posted, 1)).rejects.toThrow("refused");
    await (await k.runtime.conversationFor(P1)).waitForIdle(ctx);
    expect((await k.chat.conversationOf(P1))?.wakes).toBe(0);
    expect((await k.chat.pendingSubmissions(P1)).map((x) => x.message.id)).toEqual([posted.id]);

    k.model.unavailable("no-credential");
    await k.post("two", "k2");
    expect(await orchestratorTexts(k)).toEqual([unavailableText("no-credential")]);
  });

  test("a wake with nothing pending configures the conversation and submits nothing", async () => {
    kit = await setupRuntime();
    const k = kit;
    const wake = createWake({
      source: k.model.source,
      projects: k.projects,
      chat: k.chat,
      service: k.linked,
      clock: k.clock,
      logger: k.logger,
      tracer: k.tracer,
      conversations: { conversationFor: (p) => k.runtime.conversationFor(p) },
    });
    await wake.wakeProject(P1);
    const c = await conversationOf(k);
    expect(await chatUserData(c)).toEqual([]);
    expect((await c.agent(ctx)).model).toEqual({ provider: "faux", modelId: ROUTER_1 });
    // A wake counts once the conversation took a message: none was taken.
    expect((await k.chat.conversationOf(P1))?.wakes).toBe(0);
  });

  test("App wiring before providers exist", async () => {
    kit = await setupRuntime({ source: unavailableModelSource });
    await kit.post("hello", "k1");
    expect(await orchestratorTexts(kit)).toEqual([unavailableText("no-credential")]);
    expect(await kit.chat.conversationOf(P1)).toBeUndefined();
  });
});

describe("failed record read", () => {
  test("the message stays pending, nothing is submitted, and the next wake submits it once", async () => {
    kit = await setupRuntime({ script: answers(2) });
    const k = kit;
    k.unlink();
    const posted = await k.post("one", "k1");
    let reads = 0;
    const wake = createWake({
      source: k.model.source,
      projects: k.projects,
      chat: k.chat,
      service: {
        ...k.linked,
        statusSnapshot: async (p) => {
          reads += 1;
          if (reads === 1) throw new Error("unreadable");
          return k.linked.statusSnapshot(p);
        },
      },
      clock: k.clock,
      logger: k.logger,
      tracer: k.tracer,
      conversations: { conversationFor: (p) => k.runtime.conversationFor(p) },
    });
    await expect(wake.submitMessage(P1, posted, 1)).rejects.toThrow("unreadable");
    const c = await conversationOf(k);
    expect(await entries(c)).toEqual([]);
    expect((await k.chat.pendingSubmissions(P1)).map((x) => x.message.id)).toEqual([posted.id]);

    await wake.wakeProject(P1);
    await wake.wakeProject(P1);
    await conversationOf(k);
    expect(await chatUserData(c)).toEqual([{ messageId: posted.id, attempt: 1 }]);
    expect(await k.chat.pendingSubmissions(P1)).toEqual([]);
  });
});

describe("compaction thresholds and input size", () => {
  const SMALL = { id: ROUTER_1, contextWindow: 32_000, maxTokens: 4000 };
  const LARGE = { id: ROUTER_2, contextWindow: 1_000_000, maxTokens: 64_000 };
  const thresholds = async (k: RuntimeKit) =>
    (await (await conversationOf(k)).agent(ctx)).compaction;

  test("Thresholds follow the model", async () => {
    kit = await setupRuntime({ script: answers(6), models: [SMALL, LARGE] });
    await kit.post("one", "k1");
    expect(await thresholds(kit)).toEqual({
      reserveTokens: 5600,
      keepRecentTokens: 8000,
      backgroundTokens: 10_400,
    });
    kit.projects.add(P1, undefined, model(ROUTER_2));
    await kit.post("two", "k2");
    expect(await thresholds(kit)).toEqual({
      reserveTokens: 114_000,
      keepRecentTokens: 250_000,
      backgroundTokens: 386_000,
    });
  });

  test("Model without a window", async () => {
    const none = { id: ROUTER_1, contextWindow: 0, maxTokens: 4000 };
    kit = await setupRuntime({ script: answers(2), models: [none] });
    await kit.post("one", "k1");
    expect((await thresholds(kit))?.reserveTokens).toBe(5600);
  });

  test("text that is not ASCII raises the answer room and lowers the kept context", async () => {
    kit = await setupRuntime({ script: answers(2), models: [SMALL] });
    await kit.post("中".repeat(2000), "k1");
    const set = await thresholds(kit);
    expect(set?.reserveTokens).toBeGreaterThan(5600);
    expect(set?.keepRecentTokens).toBeLessThan(8000);
  });

  test("a message that joins a run keeps the thresholds of the run", async () => {
    kit = await setupRuntime({ models: [SMALL] });
    const k = kit;
    k.model.faux.setResponses([
      async () => {
        await k.post("中".repeat(2000), "k2");
        return fauxAssistantMessage(fauxToolCall("get_status", {}), { stopReason: "toolUse" });
      },
      ...answers(3),
    ]);
    await k.post("first", "k1");
    expect((await thresholds(k))?.keepRecentTokens).toBe(8000);
  });

  test("a message that joins a run sets the thresholds of a conversation that has none", async () => {
    kit = await setupRuntime({ models: [SMALL] });
    const k = kit;
    k.model.faux.setResponses([
      async () => {
        await k.post("second", "k1");
        return fauxAssistantMessage(fauxToolCall("get_status", {}), { stopReason: "toolUse" });
      },
      ...answers(3),
    ]);
    await k.wake(P1, "from before the upgrade");
    expect((await thresholds(k))?.reserveTokens).toBe(5600);
  });

  test("a model change while a run works changes the thresholds at once", async () => {
    kit = await setupRuntime({ models: [SMALL, LARGE] });
    const k = kit;
    k.model.faux.setResponses([
      async () => {
        k.projects.add(P1, undefined, model(ROUTER_2));
        await k.post("second", "k2");
        return fauxAssistantMessage(fauxToolCall("get_status", {}), { stopReason: "toolUse" });
      },
      ...answers(3),
    ]);
    await k.post("first", "k1");
    expect((await thresholds(k))?.keepRecentTokens).toBe(250_000);
  });

  test("Long message is forwarded in full", async () => {
    const text = `start ${"x".repeat(19_980)} end`;
    kit = await setupRuntime({ models: [SMALL] });
    kit.changes.add({ id: "c1", projectId: P1, stage: "started", mainSession: "s1" });
    kit.model.faux.setResponses([
      fauxAssistantMessage(
        fauxToolCall("route_message", {
          messageId: "msg-1",
          decision: "attach",
          target: "ref:change/c1@1",
          reason: "it says so",
          evidence: ["start"],
        }),
        { stopReason: "toolUse" },
      ),
      ...answers(2),
    ]);
    await kit.post(text, "k1");
    const c = await conversationOf(kit);
    const input = inputText((await entries(c)).find((e) => e.kind === CHAT_USER_ENTRY));
    expect(input).toStartWith("User message msg-1:\nstart ");
    expect(input).toEndWith(" end");
    expect(input).toContain("characters left out");
    expect(estimateTokens(input)).toBeLessThanOrEqual(3200);
    const [sent] = await kit.queue.list({ sessionId: idOf("session", "s1") });
    expect(sent?.text).toBe(text);
  });
});
