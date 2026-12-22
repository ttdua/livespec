import { afterEach, describe, expect, test } from "bun:test";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/chord/context";
import {
  fauxAssistantMessage,
  fauxToolCall,
  type FauxResponseStep,
} from "@earendil-works/pi-ai/providers/faux";
import { LiveDoc, type Conversation, type EntryRecord } from "@earendil-works/pi-durable";
import { idOf } from "@livespec/contracts";
import { routingAttempt } from "../../src/domain/attempt.ts";
import { NOT_ROUTED_REASON, RUN_FAILED_REASON, runFailedText } from "../../src/domain/texts.ts";
import { P1 } from "../testing/testbed.ts";
import { setupRuntime, type RuntimeKit } from "../testing/runtime-kit.ts";
import { ROUTE_NUDGE_ENTRY } from "../../src/runtime/run-entries.ts";

let kit: RuntimeKit | undefined;
afterEach(async () => {
  await kit?.dispose();
  kit = undefined;
});

const answer = (text = "ok") => fauxAssistantMessage(text);
const toolTurn = (name: string, args: Parameters<typeof fauxToolCall>[1]) =>
  fauxAssistantMessage(fauxToolCall(name, args), { stopReason: "toolUse" });
const routeReply = (messageId: string, quote: string) =>
  toolTurn("route_message", {
    messageId,
    decision: "reply",
    reason: "a question",
    evidence: [quote],
  });
/** A provider error pi-durable does not retry, so the run fails at once. */
const modelError = () =>
  fauxAssistantMessage("", { stopReason: "error", errorMessage: "bad request" });

/** Waits for the conversation to be idle and for the failures it left to be handled. */
async function settled(k: RuntimeKit): Promise<Conversation> {
  const c = await k.runtime.conversationFor(P1);
  await c.waitForIdle(ctx);
  await k.runtime.settled();
  return c;
}

async function entries(c: Conversation): Promise<readonly EntryRecord[]> {
  return (await c.entries({ order: "ascending" }, 500, undefined, ctx)).items;
}

async function routingOf(k: RuntimeKit, messageId: string) {
  const found = await k.routing.get(P1, messageId);
  if (!found.ok) throw new Error(`no routing for ${messageId}`);
  return found.value;
}

async function orchestratorTexts(k: RuntimeKit): Promise<string[]> {
  const page = await k.chat.page(P1, { limit: 50 });
  return page.filter((m) => m.author === "orchestrator").map((m) => m.text);
}

describe("routing invariant", () => {
  test("Model routes the message", async () => {
    kit = await setupRuntime();
    kit.model.faux.setResponses([routeReply("msg-1", "hello"), answer("done")]);
    await kit.post("hello there", "k1");
    const c = await settled(kit);
    const record = await routingOf(kit, "msg-1");
    expect(record.current.decision).toBe("reply");
    expect(record.reason).toBe("a question");
    expect(record.redirects).toEqual([]);
    expect(kit.model.faux.state.callCount).toBe(2);
    expect((await entries(c)).some((e) => e.kind === ROUTE_NUDGE_ENTRY)).toBe(false);
  });

  test("Model forgets to route", async () => {
    kit = await setupRuntime();
    kit.model.faux.setResponses([answer("first"), answer("second")]);
    await kit.post("hello there", "k1");
    const c = await settled(kit);
    const nudges = (await entries(c)).filter((e) => e.kind === ROUTE_NUDGE_ENTRY);
    expect(nudges.map((e) => e.data)).toEqual([{ messageIds: ["msg-1"] }]);
    expect(kit.model.faux.state.callCount).toBe(2);
    const record = await routingOf(kit, "msg-1");
    expect(record.current.decision).toBe("reply");
    expect(record.reason).toBe(NOT_ROUTED_REASON);
    expect(await orchestratorTexts(kit)).toEqual([]);
  });

  test("Run fails", async () => {
    kit = await setupRuntime();
    kit.model.faux.setResponses([routeReply("msg-1", "one"), answer(), modelError()]);
    await kit.post("one", "k1");
    await settled(kit);
    await kit.post("two", "k2");
    await settled(kit);
    const record = await routingOf(kit, "msg-2");
    expect(record.current.decision).toBe("reply");
    expect(record.reason).toBe(RUN_FAILED_REASON);
    expect((await routingOf(kit, "msg-1")).reason).toBe("a question");
    expect(await orchestratorTexts(kit)).toEqual([runFailedText]);
  });

  test("the watcher routes a failed run as it ends, without a drain", async () => {
    kit = await setupRuntime();
    kit.model.faux.setResponses([modelError()]);
    await kit.post("two", "k2");
    await (await kit.runtime.conversationFor(P1)).waitForIdle(ctx);
    const k = kit;
    const deadline = Date.now() + 2000;
    while (!(await k.routing.get(P1, "msg-1")).ok && Date.now() < deadline) {
      await Bun.sleep(10);
    }
    expect((await routingOf(k, "msg-1")).reason).toBe(RUN_FAILED_REASON);
  });

  test("Run fails, then the reopened runtime routes its messages once", async () => {
    kit = await setupRuntime();
    const k = kit;
    k.model.faux.setResponses([modelError()]);
    // The process stops before the failure is handled: both app writes fail.
    const { routeFallback, postOrchestratorMessage } = k.linked;
    const crash = async () => Promise.reject(new Error("stopped"));
    Object.assign(k.linked, { routeFallback: crash, postOrchestratorMessage: crash });
    await k.post("two", "k2");
    await settled(k);
    expect((await k.routing.get(P1, "msg-1")).ok).toBe(false);
    Object.assign(k.linked, { routeFallback, postOrchestratorMessage });

    await k.reopen();
    await k.runtime.settled();
    await k.reopen();
    await k.runtime.settled();
    const record = await routingOf(k, "msg-1");
    expect(record.reason).toBe(RUN_FAILED_REASON);
    expect(record.redirects).toEqual([]);
    expect(await orchestratorTexts(k)).toEqual([runFailedText]);
  });

  test("a fallback that fails once is retried in the same process", async () => {
    kit = await setupRuntime();
    const k = kit;
    k.model.faux.setResponses([modelError()]);
    const { routeFallback } = k.linked;
    let failures = 1;
    Object.assign(k.linked, {
      routeFallback: async (...args: Parameters<typeof routeFallback>) => {
        if (failures-- > 0) throw new Error("transient");
        return routeFallback(...args);
      },
    });
    await k.post("two", "k2");
    await settled(k);
    await k.runtime.settled();
    expect((await routingOf(k, "msg-1")).reason).toBe(RUN_FAILED_REASON);
    expect(await orchestratorTexts(k)).toEqual([runFailedText]);
  });

  test("Message of a failed run is routed after a restart though later runs answered", async () => {
    kit = await setupRuntime();
    const k = kit;
    k.model.faux.setResponses([
      async () => {
        await k.post("second", "k2");
        return modelError();
      },
      routeReply("msg-2", "second"),
      answer("done"),
      routeReply("msg-3", "third"),
      answer("done"),
    ]);
    // The process stops before the in-process fallback finishes: its app writes fail.
    const { routeFallback, postOrchestratorMessage } = k.linked;
    const crash = async () => Promise.reject(new Error("stopped"));
    Object.assign(k.linked, { routeFallback: crash, postOrchestratorMessage: crash });
    await k.post("first", "k1");
    await settled(k);
    // A later run replaces the failure the next open would have read.
    await k.post("third", "k3");
    const c = await settled(k);
    expect((await k.runtime.harness.snapshot(LiveDoc, c.id, ctx))?.runFailure).toBeUndefined();
    expect((await k.routing.get(P1, "msg-1")).ok).toBe(false);
    Object.assign(k.linked, { routeFallback, postOrchestratorMessage });

    await k.reopen();
    await k.runtime.settled();
    expect((await routingOf(k, "msg-1")).reason).toBe(RUN_FAILED_REASON);
    expect((await routingOf(k, "msg-2")).reason).toBe("a question");
    expect((await routingOf(k, "msg-3")).reason).toBe("a question");
    expect(await orchestratorTexts(k)).toEqual([runFailedText]);
  });

  test("no duplicate failure message after a crash between post and routing", async () => {
    kit = await setupRuntime();
    const k = kit;
    k.model.faux.setResponses([
      async () => {
        await k.post("second", "k2");
        return modelError();
      },
      routeReply("msg-2", "second"),
      answer("done"),
      routeReply("msg-4", "third"),
      answer("done"),
    ]);
    // The failure message is posted, then the process stops before the routing.
    const { routeFallback } = k.linked;
    Object.assign(k.linked, { routeFallback: async () => Promise.reject(new Error("stopped")) });
    await k.post("first", "k1");
    await settled(k);
    await k.post("third", "k3");
    await settled(k);
    expect((await k.routing.get(P1, "msg-1")).ok).toBe(false);
    expect(await orchestratorTexts(k)).toEqual([runFailedText]);
    Object.assign(k.linked, { routeFallback });

    await k.reopen();
    await k.runtime.settled();
    expect((await routingOf(k, "msg-1")).reason).toBe(RUN_FAILED_REASON);
    expect(await orchestratorTexts(k)).toEqual([runFailedText]);
  });

  test("a model-written message with the failure text does not suppress the failure message", async () => {
    kit = await setupRuntime();
    const k = kit;
    k.model.faux.setResponses([modelError()]);
    const { routeFallback, postOrchestratorMessage } = k.linked;
    const crash = async () => Promise.reject(new Error("stopped"));
    Object.assign(k.linked, { routeFallback: crash, postOrchestratorMessage: crash });
    await k.post("first", "k1");
    await settled(k);
    Object.assign(k.linked, { routeFallback, postOrchestratorMessage });
    await k.linked.postOrchestratorMessage({ projectId: P1, text: runFailedText, key: "model-1" });
    await k.reopen();
    await k.runtime.settled();
    expect((await routingOf(k, "msg-1")).reason).toBe(RUN_FAILED_REASON);
    expect(await orchestratorTexts(k)).toEqual([runFailedText, runFailedText]);
  });

  test("failures of two runs post two messages", async () => {
    kit = await setupRuntime();
    const k = kit;
    k.model.faux.setResponses([modelError(), modelError()]);
    await k.post("first", "k1");
    await settled(k);
    await k.post("second", "k2");
    await settled(k);
    expect(await orchestratorTexts(k)).toEqual([runFailedText, runFailedText]);
  });

  test("a submitted thread reply orphaned on an idle conversation is routed after a restart", async () => {
    kit = await setupRuntime();
    const k = kit;
    const c1 = idOf("change", "c1");
    k.changes.add({ id: "c1", projectId: P1, stage: "closed" });
    const stored = await k.chat.insert({
      projectId: P1,
      author: "user",
      text: "one more thing",
      references: [],
      widgets: [],
      thread: { kind: "change", id: c1 },
      key: "k1",
      at: new Date(1000),
    });
    // Handed to the conversation, then the process stopped before the run could route it.
    await k.chat.markSubmitted(P1, stored.message.id, 1);
    await k.runtime.conversationFor(P1);
    await k.reopen();
    await k.runtime.settled();
    expect((await routingOf(k, stored.message.id)).reason).toBe(RUN_FAILED_REASON);
  });

  test("reconcile leaves the messages of a live run to that run", async () => {
    kit = await setupRuntime();
    const k = kit;
    const gate = Promise.withResolvers<undefined>();
    const reached = Promise.withResolvers<undefined>();
    k.model.faux.setResponses([
      async () => {
        reached.resolve(undefined);
        await gate.promise;
        return routeReply("msg-1", "hello");
      },
      answer("done"),
    ]);
    await k.post("hello", "k1");
    await reached.promise;
    await k.runtime.reconcile();
    expect((await k.routing.get(P1, "msg-1")).ok).toBe(false);
    gate.resolve(undefined);
    await settled(k);
    expect((await routingOf(k, "msg-1")).reason).toBe("a question");
    expect(await orchestratorTexts(k)).toEqual([]);
  });

  test("Steered message behind a failed run is not failed", async () => {
    kit = await setupRuntime();
    const k = kit;
    k.model.faux.setResponses([
      async () => {
        await k.post("second", "k2");
        return modelError();
      },
      routeReply("msg-2", "second"),
      answer("done"),
    ]);
    await k.post("first", "k1");
    await settled(k);
    expect((await routingOf(k, "msg-1")).reason).toBe(RUN_FAILED_REASON);
    const second = await routingOf(k, "msg-2");
    expect(second.reason).toBe("a question");
    expect(await orchestratorTexts(k)).toEqual([runFailedText]);
  });

  test("Handed-back message left unrouted", async () => {
    kit = await setupRuntime();
    kit.model.faux.setResponses([answer("first"), answer("second")]);
    const c1 = kit.changes.add({ id: "c1", projectId: P1, stage: "started", mainSession: "s1" });
    const stored = await kit.chat.insert({
      projectId: P1,
      author: "user",
      text: "fix the cap",
      references: [],
      widgets: [],
      key: "k1",
      at: new Date(1000),
    });
    const id = stored.message.id;
    await kit.chat.markSubmitted(P1, id, 1);
    await kit.routing.record({
      projectId: P1,
      messageId: id,
      routing: { decision: "attach", changeId: c1 },
      reason: "r",
      evidence: ["fix the cap"],
    });
    const handed = await kit.linked.handBack(P1, id, "not for this change");
    expect(handed.ok).toBe(true);
    const c = await settled(kit);
    expect((await entries(c)).filter((e) => e.kind === ROUTE_NUDGE_ENTRY)).toHaveLength(1);
    const record = await routingOf(kit, id);
    expect(record.routing).toMatchObject({ decision: "attach", changeId: idOf("change", "c1") });
    expect(record.redirects.map((r) => r.decision)).toEqual(["reply"]);
    expect(await kit.chat.isHandedBack(P1, id, routingAttempt(record))).toBe(false);
  });

  test("Turn limit", async () => {
    kit = await setupRuntime();
    const loop: FauxResponseStep[] = Array.from({ length: 25 }, () => toolTurn("get_status", {}));
    kit.model.faux.setResponses(loop);
    await kit.post("keep going", "k1");
    const c = await settled(kit);
    expect(kit.model.faux.state.callCount).toBe(20);
    const live = await kit.runtime.harness.snapshot(LiveDoc, c.id, ctx);
    expect(live?.runFailure?.reason).toBe("turn_limit");
    expect((await routingOf(kit, "msg-1")).reason).toBe(RUN_FAILED_REASON);
    expect(await orchestratorTexts(kit)).toEqual([runFailedText]);
  });
});
