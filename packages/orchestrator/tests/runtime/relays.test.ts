import { afterEach, describe, expect, test } from "bun:test";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/chord/context";
import { fauxAssistantMessage, type FauxResponseStep } from "@earendil-works/pi-ai/providers/faux";
import { UserEntry, type Conversation, type EntryRecord } from "@earendil-works/pi-durable";
import {
  idOf,
  type EventOf,
  type EventPayloads,
  type EventType,
  type ProjectId,
} from "@livespec/contracts";
import { subscribeOrchestratorEvents } from "../../src/server/subscribe-events.ts";
import { P1, P2 } from "../testing/testbed.ts";
import { setupRuntime, type RuntimeKit } from "../testing/runtime-kit.ts";
import { NOTICE_ENTRY } from "../../src/runtime/relays.ts";

let kit: RuntimeKit | undefined;
let unsubscribe: (() => void) | undefined;
afterEach(async () => {
  unsubscribe?.();
  await kit?.dispose();
  kit = undefined;
});

const answers = (n: number): FauxResponseStep[] =>
  Array.from({ length: n }, () => fauxAssistantMessage("ok"));

const C1 = idOf("change", "c1");
const C2 = idOf("change", "c2");

async function start(script: readonly FauxResponseStep[] = []): Promise<RuntimeKit> {
  const k = (kit = await setupRuntime({ script }));
  unsubscribe = subscribeOrchestratorEvents(k.bus, {
    chat: k.chat,
    conversation: k.link,
    logger: k.logger,
  });
  return k;
}

function event<T extends EventType>(
  type: T,
  payload: EventPayloads[T],
  id = "e1",
  projectId: ProjectId = P1,
): EventOf<T> {
  return { id: idOf("event", id), type, occurredAt: new Date(0), projectId, payload };
}

async function idleConversation(k: RuntimeKit, p: ProjectId = P1): Promise<Conversation> {
  const c = await k.runtime.conversationFor(p);
  await c.waitForIdle(ctx);
  await k.runtime.settled();
  return c;
}

async function entries(c: Conversation): Promise<readonly EntryRecord[]> {
  return (await c.entries({ order: "ascending" }, 200, undefined, ctx)).items;
}

function textOf(entry: EntryRecord): string {
  const message = entry.model?.[0];
  return message?.role === "user" && typeof message.content === "string" ? message.content : "";
}

/** The texts of the relay inputs the conversation received (not the routing nudges). */
async function relayInputs(c: Conversation): Promise<string[]> {
  return (await entries(c))
    .filter((e) => UserEntry.is(e))
    .map(textOf)
    .filter((text) => text.startsWith("Relay "));
}

/** A user message left unrouted gets one nudge (Task 8), so its run takes two answers. */
const USER_RUN = 2;

async function notices(c: Conversation): Promise<unknown[]> {
  return (await entries(c)).filter((e) => e.kind === NOTICE_ENTRY).map((e) => e.data);
}

describe("relays", () => {
  test("Request relay wakes the orchestrator", async () => {
    const k = await start(answers(1));
    await k.bus.publish([
      event("request.opened", {
        requestId: idOf("request", "rq1"),
        kind: "question",
        changeId: C1,
      }),
    ]);
    const c = await idleConversation(k);
    const inputs = await relayInputs(c);
    expect(inputs).toHaveLength(1);
    expect(inputs[0]).toContain("rq1");
    expect(inputs[0]).toContain("c1");
    expect(inputs[0]).toContain("question");
    expect(k.model.faux.state.callCount).toBe(1);
    expect((await entries(c)).at(-1)?.model?.[0]?.role).toBe("assistant");
    const record = await c.commit((tx) => tx.submissionByRequest(c.id, "relay:e1"), ctx);
    expect(record?.status).toBe("done");
  });

  test("Repeated relay", async () => {
    const k = await start(answers(2));
    const merged = event("change.merged", { changeId: C1, sha: "abc" });
    await k.bus.publish([merged]);
    await idleConversation(k);
    await k.bus.publish([merged]);
    const c = await idleConversation(k);
    expect(await relayInputs(c)).toEqual(["Relay change-merged: change c1."]);
    expect(k.model.faux.state.callCount).toBe(1);
  });

  test("Report relay", async () => {
    const k = await start(answers(2));
    const report = { reportId: "r1", changeId: C1, kind: "blocked", summary: "a secret" } as const;
    await k.linked.relay(P1, report);
    await idleConversation(k);
    await k.linked.relay(P1, report);
    const c = await idleConversation(k);
    const inputs = await relayInputs(c);
    expect(inputs).toHaveLength(1);
    expect(inputs[0]).toContain("c1");
    expect(inputs[0]).toContain("blocked");
    expect(inputs[0]).not.toContain("secret");
    const record = await c.commit((tx) => tx.submissionByRequest(c.id, "relay:p1:r1"), ctx);
    expect(record?.status).toBe("done");
  });

  test("Relay while unavailable", async () => {
    const k = await start(answers(USER_RUN));
    k.model.unavailable("no-credential");
    const merged = event("change.merged", { changeId: C1, sha: "abc" });
    await k.bus.publish([merged]);
    k.model.unavailable(undefined);
    await k.bus.publish([merged]);
    await k.post("hello", "k1");
    const c = await idleConversation(k);
    expect(await notices(c)).toEqual([
      { eventId: "e1", type: "change.merged", ids: { change: "c1" } },
    ]);
    expect(await relayInputs(c)).toEqual([]);
    // The one run is the user message's; no unavailable message was posted for the relay.
    expect(k.model.faux.state.callCount).toBe(USER_RUN);
    const page = await k.chat.page(P1, { limit: 10 });
    expect(page.filter((m) => m.author === "orchestrator")).toEqual([]);
  });

  test("Own scope decision is not relayed", async () => {
    const k = await start(answers(USER_RUN));
    const c1 = k.changes.add({ id: "c1", projectId: P1, stage: "started", mainSession: "s1" });
    k.changes.add({ id: "c2", projectId: P1, stage: "started", mainSession: "s2" });
    await k.post("cover the cli too", "k1");
    await idleConversation(k);
    const open = k.requests.open;
    let opened: EventOf<"request.opened"> | undefined;
    // The requests service publishes after commit, inside `open`: the relay runs before it returns.
    k.requests.open = async (raw) => {
      const result = await open(raw);
      if (result.ok) {
        opened = event(
          "request.opened",
          { requestId: idOf("request", result.value.id), kind: "scope-decision", changeId: c1 },
          "e-own",
        );
        await k.bus.publish([opened]);
      }
      return result;
    };
    const called = await k.call("request_scope_decision", {
      messageId: "msg-1",
      target: "ref:change/c1@1",
      ask: "Amend or open a new change?",
      whyNow: "The plan is approved",
      amendCost: "Replans c1",
      newChangeCost: "A second change",
    });
    expect(called.outcome).toBe("ok");
    if (opened === undefined) throw new Error("no request.opened");
    await k.bus.publish([opened]);
    const foreign = event(
      "request.opened",
      { requestId: idOf("request", "rq9"), kind: "scope-decision", changeId: C2 },
      "e-foreign",
    );
    k.model.faux.appendResponses(answers(1));
    await k.bus.publish([foreign]);
    const c = await idleConversation(k);
    const inputs = await relayInputs(c);
    expect(inputs).toHaveLength(1);
    expect(inputs[0]).toContain("rq9");
    const own = await c.commit((tx) => tx.submissionByRequest(c.id, "relay:e-own"), ctx);
    expect(own).toBeUndefined();
  });

  test("Removed project", async () => {
    const k = await start(answers(1));
    k.projects.remove(P2);
    await k.bus.publish([event("change.merged", { changeId: C1, sha: "abc" }, "e1", P2)]);
    await k.bus.publish([event("change.started", { changeId: C1 }, "e2", P2)]);
    expect(await k.chat.conversationOf(P2)).toBeUndefined();
    expect(k.model.faux.state.callCount).toBe(0);
  });
});

describe("notices", () => {
  test("Notice does not wake", async () => {
    const k = await start(answers(USER_RUN));
    await k.post("hello", "k1");
    await idleConversation(k);
    await k.bus.publish([
      event("change.phase-entered", { changeId: C1, phaseId: "build", phaseKind: "build" }),
    ]);
    const c = await idleConversation(k);
    expect(await notices(c)).toEqual([
      {
        eventId: "e1",
        type: "change.phase-entered",
        ids: { change: "c1", phase: "build", phaseKind: "build" },
      },
    ]);
    expect((await entries(c)).at(-1)?.kind).toBe(NOTICE_ENTRY);
    expect(k.model.faux.state.callCount).toBe(USER_RUN);
  });

  test("Notice creates the conversation", async () => {
    const k = await start();
    expect(await k.chat.conversationOf(P1)).toBeUndefined();
    await k.bus.publish([event("change.started", { changeId: C1 })]);
    await k.bus.publish([event("change.started", { changeId: C1 })]);
    expect(await k.chat.conversationOf(P1)).toBeDefined();
    const c = await idleConversation(k);
    expect(await notices(c)).toEqual([
      { eventId: "e1", type: "change.started", ids: { change: "c1" } },
    ]);
    expect(await relayInputs(c)).toEqual([]);
    expect(k.model.faux.state.callCount).toBe(0);
  });

  test("events the orchestrator does not follow write nothing", async () => {
    const k = await start();
    await k.bus.publish([event("change.interrupted", { changeId: C1 })]);
    expect(await k.chat.conversationOf(P1)).toBeUndefined();
  });
});
