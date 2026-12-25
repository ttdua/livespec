import { afterEach, describe, expect, test } from "bun:test";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/chord/context";
import {
  fauxAssistantMessage,
  fauxToolCall,
  type FauxResponseStep,
} from "@earendil-works/pi-ai/providers/faux";
import type { Conversation, EntryRecord } from "@earendil-works/pi-durable";
import { idOf } from "@livespec/contracts";
import { WAKE_CONTEXT_ENTRY } from "../../src/runtime/notices.ts";
import { createWake, type Wake } from "../../src/runtime/wake.ts";
import { promptText } from "../testing/faux-model-source.ts";
import { seedRouted } from "../testing/seed-history.ts";
import { P1 } from "../testing/testbed.ts";
import { ROUTER_1, ROUTER_2, setupRuntime, type RuntimeKit } from "../testing/runtime-kit.ts";

let kit: RuntimeKit | undefined;
afterEach(async () => {
  await kit?.dispose();
  kit = undefined;
});

const answer = () => fauxAssistantMessage("ok");
/** Enough for runs that end after one nudge. */
const answers = (n: number): FauxResponseStep[] => Array.from({ length: n }, answer);
const calls = (name: string, args: Parameters<typeof fauxToolCall>[1]) =>
  fauxAssistantMessage(fauxToolCall(name, args), { stopReason: "toolUse" });

const LARGE = { id: ROUTER_1, contextWindow: 1_000_000, maxTokens: 64_000 };

async function start(options: Parameters<typeof setupRuntime>[0] = {}): Promise<RuntimeKit> {
  kit = await setupRuntime(options);
  return kit;
}

async function idle(k: RuntimeKit): Promise<Conversation> {
  const c = await k.runtime.conversationFor(P1);
  await c.waitForIdle(ctx);
  await k.runtime.settled();
  return c;
}

async function entries(c: Conversation): Promise<readonly EntryRecord[]> {
  return (await c.entries({ order: "ascending" }, 200, undefined, ctx)).items;
}

const contexts = async (c: Conversation) =>
  (await entries(c)).filter((e) => e.kind === WAKE_CONTEXT_ENTRY);

const occurrences = (text: string, part: string): number => text.split(part).length - 1;

function wakeOf(k: RuntimeKit, conversationFor: (c: Conversation) => Conversation): Wake {
  return createWake({
    source: k.model.source,
    projects: k.projects,
    chat: k.chat,
    service: k.linked,
    clock: k.clock,
    logger: k.logger,
    tracer: k.tracer,
    conversations: {
      conversationFor: async (p) => conversationFor(await k.runtime.conversationFor(p)),
    },
  });
}

/** A conversation whose `submit` fails, as a process that stops before the input is admitted. */
const stopsBeforeSubmit = (real: Conversation): Conversation =>
  new Proxy(real, {
    get: (target, name) => {
      if (name === "submit") return async () => Promise.reject(new Error("stopped"));
      const value: unknown = Reflect.get(target, name);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });

describe("fresh context of a wake", () => {
  test("Second wake sees records, not the old transcript", async () => {
    const k = await start({ script: [calls("get_status", {}), ...answers(6)] });
    await k.post("limit the logins", "k1");
    await idle(k);
    const before = k.model.requests.sizes.length;
    await k.post("and the signups", "k2");
    const c = await idle(k);
    const request = k.requestAfter(before);
    const text = promptText(request);
    expect(occurrences(text, "limit the logins")).toBe(1);
    expect(text).toMatch(/<data source="recent-conversation">\n[\s\S]*limit the logins/);
    expect(request.filter((m) => m.role === "toolResult" || m.role === "assistant")).toEqual([]);
    const stored = await entries(c);
    expect(stored.some((e) => e.kind === "pi.tool-result")).toBe(true);
    expect(await contexts(c)).toHaveLength(2);
  });

  test("Stop between the context and the input", async () => {
    const k = await start({ script: answers(3) });
    k.unlink();
    const posted = await k.post("limit the logins", "k1");
    await expect(wakeOf(k, stopsBeforeSubmit).submitMessage(P1, posted, 1)).rejects.toThrow(
      "stopped",
    );
    expect(await contexts(await idle(k))).toHaveLength(1);
    await k.reopen();
    await k.linked.start();
    const c = await idle(k);
    const text = promptText(k.requestAfter(0));
    expect(occurrences(text, '<data source="project-status">')).toBe(1);
    expect(occurrences(text, "limit the logins")).toBe(1);
    expect(await contexts(c)).toHaveLength(2);
    const inputs = (await entries(c)).filter((e) => e.kind === "livespec.chat-user");
    expect(inputs).toHaveLength(1);
  });

  /**
   * `real`, whose queued writes are placed between the two reads of a new context (the history and
   * the inbox, the second commit), whichever starts first: the second read waits for the placement.
   */
  function placesBetweenReads(real: Conversation): Conversation {
    let placement: Promise<unknown> | undefined;
    let commits = 0;
    const place = () => {
      const model = [{ role: "user" as const, content: "late summary", timestamp: 0 }];
      return real.submit({ type: "write", entry: { kind: "test.late", model } }, ctx);
    };
    const read = async <T>(run: () => Promise<T>): Promise<T> => {
      if (placement !== undefined) {
        await placement;
        return run();
      }
      const first = run();
      placement = first.then(place);
      const result = await first;
      await placement;
      return result;
    };
    const entriesOf: Conversation["entries"] = (...args) => read(() => real.entries(...args));
    const commitOf: Conversation["commit"] = (...args) => {
      commits += 1;
      return commits === 2 ? read(() => real.commit(...args)) : real.commit(...args);
    };
    return new Proxy(real, {
      get: (target, name) => {
        if (name === "entries") return entriesOf;
        if (name === "commit") return commitOf;
        const value: unknown = Reflect.get(target, name);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
  }

  test("a queued notice placed between the reads of a new context is shown once", async () => {
    const k = await start();
    const working = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    k.model.faux.setResponses([
      async () => {
        working.resolve();
        await release.promise;
        return answer();
      },
      ...answers(3),
    ]);
    await k.post("one", "k1");
    await working.promise;
    await k.runtime.notice(P1, { eventId: "e1", type: "change.started", ids: { change: "c1" } });
    const aborted = (await k.runtime.conversationFor(P1)).abort(ctx);
    release.resolve();
    await aborted;
    await idle(k);
    k.unlink();
    const posted = await k.post("two", "k2");
    const before = k.model.requests.sizes.length;
    await wakeOf(k, placesBetweenReads).submitMessage(P1, posted, 1);
    const c = await idle(k);
    expect((await entries(c)).some((e) => e.kind === "test.late")).toBe(true);
    expect(occurrences(promptText(k.requestAfter(before)), "[e1]")).toBe(1);
  });

  test("Message during a run joins its context", async () => {
    const k = await start();
    k.model.faux.setResponses([
      async () => {
        await k.post("second message", "k2");
        return calls("get_status", {});
      },
      ...answers(3),
    ]);
    await k.post("first message", "k1");
    const c = await idle(k);
    expect(await contexts(c)).toHaveLength(1);
    const next = k.requestAfter(1);
    expect(next.some((m) => m.role === "toolResult")).toBe(true);
    expect(promptText(next)).toContain("second message");
  });

  test("Wake without an input", async () => {
    const k = await start();
    await wakeOf(k, (c) => c).wakeProject(P1);
    expect(await contexts(await idle(k))).toEqual([]);
  });

  test("Input is not repeated", async () => {
    const k = await start({ script: answers(2) });
    await k.post("the only mention", "k1");
    await idle(k);
    expect(occurrences(promptText(k.requestAfter(0)), "the only mention")).toBe(1);
  });

  test("Status is current at each wake", async () => {
    const k = await start({ script: answers(6) });
    k.changes.setOpen(P1, [{ id: "c4", title: "Rate limits", status: "running" }]);
    await k.post("one", "k1");
    await idle(k);
    expect(promptText(k.requestAfter(0))).toContain("change c4 [running] Rate limits");
    k.changes.setOpen(P1, []);
    k.changes.setClosed(P1, [
      {
        id: idOf("change", "c4"),
        name: "Rate limits",
        outcome: "merged",
        closedAt: k.clock.now(),
      },
    ]);
    const before = k.model.requests.sizes.length;
    await k.post("two", "k2");
    await idle(k);
    const text = promptText(k.requestAfter(before));
    expect(text).toContain("closed change c4 [merged] Rate limits");
    expect(text).not.toContain("[running]");
  });

  const ask = calls("ask_clarification", {
    messageId: "msg-1",
    question: "Where should this go?",
    choices: [
      { decision: "attach", target: "ref:change/c1@1" },
      { decision: "shape", title: "Login limits" },
    ],
  });

  async function asked(): Promise<RuntimeKit> {
    const k = await start({ script: [ask, ...answers(8)] });
    k.changes.add({ id: "c1", projectId: P1, stage: "started", mainSession: "s1" });
    await k.post("limit the logins", "k1");
    await idle(k);
    return k;
  }

  test("Question after a restart", async () => {
    const k = await asked();
    await k.reopen();
    const before = k.model.requests.sizes.length;
    await k.post("something else", "k9");
    await idle(k);
    const text = promptText(k.requestAfter(before));
    const block = /<data source="open-questions">[\s\S]*?<\/data>/.exec(text)?.[0] ?? "";
    for (const part of [
      "Where should this go?",
      "attach change c1",
      '"Login limits"',
      "msg-1: limit the logins",
    ]) {
      expect(block).toContain(part);
    }
    expect(text.indexOf('source="open-questions"')).toBeLessThan(
      text.indexOf('source="recent-conversation"'),
    );
    expect(text.indexOf('source="recent-conversation"')).toBeLessThan(
      text.indexOf('source="project-status"'),
    );
  });

  test("Settled question leaves the context", async () => {
    const k = await asked();
    const [question] = await k.chat.unsettledQuestions(P1);
    const picked = await k.linked.answerQuestion(P1, question?.id ?? "", 0);
    expect(picked.ok).toBe(true);
    const before = k.model.requests.sizes.length;
    await k.post("something else", "k9");
    await idle(k);
    expect(promptText(k.requestAfter(before))).not.toContain('source="open-questions"');
  });

  test("Large window does not fill up", async () => {
    const k = await start({ script: answers(2), models: [LARGE, ROUTER_2] });
    await seedRouted(k, P1, 1000, { submitted: true });
    await k.post("newest", "k1");
    await idle(k);
    const block =
      /<data source="recent-conversation">[\s\S]*?<\/data>/.exec(
        promptText(k.requestAfter(0)),
      )?.[0] ?? "";
    expect(block.match(/^msg-\d+ user/gm)).toHaveLength(20);
    expect(block).toContain("text hs999");
    expect(block).not.toContain("text hs979\n");
  });
});
