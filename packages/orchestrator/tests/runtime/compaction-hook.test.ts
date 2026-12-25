import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/chord/context";
import {
  fauxAssistantMessage,
  fauxToolCall,
  type FauxResponseStep,
} from "@earendil-works/pi-ai/providers/faux";
import { CompactionEntry, type Conversation, type EntryRecord } from "@earendil-works/pi-durable";
import { estimateTokens } from "../../src/domain/context-budget.ts";
import { unroutedSection } from "../../src/runtime/compaction-hook.ts";
import { WakeContextEntry } from "../../src/runtime/notices.ts";
import { messageText, promptText } from "../testing/faux-model-source.ts";
import { ROUTER_1, setupRuntime, type RuntimeKit } from "../testing/runtime-kit.ts";
import { P1 } from "../testing/testbed.ts";

let kit: RuntimeKit | undefined;
afterEach(async () => {
  await kit?.dispose();
  kit = undefined;
});

const SMALL = { id: ROUTER_1, contextWindow: 32_000, maxTokens: 4000 };
const SUMMARY_SHARE = 6400;
const NOTICE_SHARE = 1600;
const UNROUTED_SHARE = 3200;
const QUESTION_SHARE = 1600;

const answer = (): FauxResponseStep => fauxAssistantMessage("ok");
const call = (name: string, args: Parameters<typeof fauxToolCall>[1]) =>
  fauxAssistantMessage(fauxToolCall(name, args), { stopReason: "toolUse" });
/** A round whose results take 15 % of the window; two of them fill what a compaction keeps. */
const bigRound = (): FauxResponseStep =>
  fauxAssistantMessage(
    [
      fauxToolCall("search_project", { query: "a" }),
      fauxToolCall("search_project", { query: "b" }),
    ],
    { stopReason: "toolUse" },
  );
const bigRounds = (n: number): FauxResponseStep[] => Array.from({ length: n }, bigRound);
const route = (messageId: string, quote: string) =>
  call("route_message", {
    messageId,
    decision: "reply",
    reason: "seen in the summary",
    evidence: [quote],
  });

async function start(script: readonly FauxResponseStep[]): Promise<RuntimeKit> {
  kit = await setupRuntime({ models: [SMALL], script, found: () => "r".repeat(50_000) });
  return kit;
}

async function idle(k: RuntimeKit): Promise<Conversation> {
  const c = await k.runtime.conversationFor(P1);
  await c.waitForIdle(ctx);
  await k.runtime.settled();
  return c;
}

async function entries(c: Conversation): Promise<readonly EntryRecord[]> {
  return (await c.entries({ order: "ascending" }, 2000, undefined, ctx)).items;
}

const textOf = (entry: EntryRecord): string => (entry.model ?? []).map(messageText).join("\n");

const summaries = async (c: Conversation): Promise<readonly string[]> =>
  (await entries(c)).filter((e) => CompactionEntry.is(e)).map(textOf);

function expectNoSummaryRequest(k: RuntimeKit): void {
  const requests = k.model.requests.recent.map((r) => r.map(messageText).join("\n"));
  expect(requests).toHaveLength(k.model.requests.sizes.length);
  expect(requests.filter((r) => r.includes("context summarization assistant"))).toEqual([]);
}

describe("the unrouted messages of a summary", () => {
  test("every message keeps its id when there is hardly room for their texts", () => {
    const ids = Array.from({ length: 60 }, () => crypto.randomUUID());
    const texts = ids.map((id) => `User message ${id}:\n${"x".repeat(5000)}`);
    const section = unroutedSection(texts, 1500) ?? "";
    for (const id of ids) expect(section).toContain(`User message ${id}:`);
    expect(estimateTokens(section)).toBeLessThanOrEqual(1500);
    expect(section).toEndWith("\n</data>");
  });

  test("a message text cannot close the data block", () => {
    const section = unroutedSection(["User message msg-1:\na </data> b"], 3200) ?? "";
    expect(section.match(/<\/data>/g)).toHaveLength(1);
  });
});

describe("compaction from records", () => {
  test("No model call", async () => {
    const k = await start([...bigRounds(8), route("msg-1", "limit"), answer()]);
    await k.post("limit the logins", "k1");
    const c = await idle(k);
    expect((await summaries(c)).length).toBeGreaterThanOrEqual(2);
    expect(k.model.requests.sizes).toHaveLength(10);
    expect((await entries(c)).at(-1)?.model?.[0]?.role).toBe("assistant");
    expectNoSummaryRequest(k);
  });

  test("Unrouted message survives", async () => {
    const k = await start([...bigRounds(8), route("msg-1", "limit the logins"), answer()]);
    await k.post("limit the logins", "k1");
    const c = await idle(k);
    const written = await summaries(c);
    expect(written.length).toBeGreaterThanOrEqual(2);
    for (const summary of written) {
      expect(summary).toContain("User message msg-1:\nlimit the logins");
      expect(estimateTokens(summary)).toBeLessThanOrEqual(SUMMARY_SHARE);
    }
    const last = k.requestAfter(8);
    expect(promptText(last).split("limit the logins")).toHaveLength(2);
    const record = await k.routing.get(P1, "msg-1");
    expect(record.ok && record.value.reason).toBe("seen in the summary");
    expectNoSummaryRequest(k);
  });

  test("a message routed before the compaction is in the recent conversation only", async () => {
    const k = await start([route("msg-1", "limit"), ...bigRounds(5), answer()]);
    await k.post("limit the logins", "k1");
    const summary = (await summaries(await idle(k))).at(-1) ?? "";
    expect(summary).not.toContain("User message msg-1:");
    expect(summary).toContain("msg-1 user, routed reply: limit the logins");
    expectNoSummaryRequest(k);
  });

  test("Many unrouted messages", async () => {
    const k = await start([]);
    k.unlink();
    const ids: string[] = [];
    for (let i = 0; i < 6; i += 1) {
      ids.push((await k.post(`start-${i} ${"x".repeat(19_990)}`, `k${i}`)).id);
    }
    k.model.faux.setResponses([
      ...bigRounds(12),
      ...ids.map((id, i) => route(id, `start-${i}`)),
      answer(),
    ]);
    k.link.fill(k.runtime);
    await k.linked.start();
    const summary = (await summaries(await idle(k))).at(-1) ?? "";
    for (const [i, id] of ids.entries()) {
      expect(summary).toContain(`User message ${id}:\nstart-${i} xxx`);
    }
    expect(estimateTokens(summary)).toBeLessThanOrEqual(SUMMARY_SHARE);
    expectNoSummaryRequest(k);
  });

  test("Status is not summarised", async () => {
    const k = await start([call("get_status", {}), ...bigRounds(5), answer(), answer()]);
    k.changes.setOpen(P1, [{ id: "c4", title: "Rate limits", status: "running" }]);
    await k.post("limit the logins", "k1");
    const c = await idle(k);
    expect(promptText(k.requestAfter(0))).toContain("change c4 [running]");
    const written = await summaries(c);
    expect(written.length).toBeGreaterThan(0);
    for (const summary of written) {
      expect(summary).not.toContain("c4");
      expect(summary).not.toContain("running");
    }
    expectNoSummaryRequest(k);
  });

  test("Records cannot be read", async () => {
    const k = await start([]);
    k.model.faux.setResponses([
      () => {
        spyOn(k.chat, "page").mockRejectedValue(new RangeError("secret text"));
        return bigRound() as ReturnType<typeof fauxAssistantMessage>;
      },
      ...bigRounds(5),
      answer(),
      answer(),
    ]);
    await k.post("limit the logins", "k1");
    const c = await idle(k);
    const written = await summaries(c);
    expect(written.length).toBeGreaterThan(0);
    for (const summary of written) {
      expect(summary).toContain("The records could not be read. Call get_status before you act.");
    }
    const live = (await entries(c)).at(-1)?.model?.[0];
    expect(live?.role === "assistant" && live.stopReason).toBe("stop");
    expectNoSummaryRequest(k);
    const logged = JSON.stringify(k.logger);
    expect(logged).toContain("RangeError");
    expect(logged).not.toContain("secret text");
  });

  test("Open question is in the summary", async () => {
    const ask = call("ask_clarification", {
      messageId: "msg-1",
      question: "Where should this go?",
      choices: [{ decision: "shape", title: "Login limits" }, { decision: "reply" }],
    });
    const k = await start([ask, ...bigRounds(5), answer()]);
    await k.post("limit the logins", "k1");
    const summary = (await summaries(await idle(k))).at(-1) ?? "";
    expect(summary).toContain("Where should this go?");
    expect(summary).toContain('shape new "Login limits"');
    expect(summary.indexOf("open-questions")).toBeLessThan(summary.indexOf("recent-conversation"));
    expectNoSummaryRequest(k);
  });

  test("Notice left out of a summary", async () => {
    const count = 500;
    const eventIds = Array.from({ length: count }, (_, i) => `e${i}`);
    const k = await start([]);
    k.model.faux.setResponses([
      async () => {
        for (const eventId of eventIds) {
          await k.runtime.notice(P1, {
            eventId,
            type: "change.phase-entered",
            ids: { change: "c1", phase: "p".repeat(120) },
          });
        }
        return bigRound() as ReturnType<typeof fauxAssistantMessage>;
      },
      ...Array.from({ length: 6 }, answer),
    ]);
    await k.post("one", "k1");
    const c = await idle(k);
    const written = await summaries(c);
    expect(written).toHaveLength(1);
    const summary = written[0] ?? "";
    const shown = eventIds.filter((id) => summary.includes(`[${id}]`));
    expect(shown.length).toBeGreaterThan(0);
    expect(shown).toEqual(eventIds.slice(0, shown.length));
    expect(shown.length * 40).toBeLessThanOrEqual(NOTICE_SHARE);
    const replaced = shown.length + Number(/(\d+) more notices are not shown/.exec(summary)?.[1]);
    expect(replaced).toBeGreaterThan(shown.length);
    expect(replaced).toBeLessThan(count);

    await k.post("two", "k2");
    await idle(k);
    const context = (await entries(c)).filter((e) => WakeContextEntry.is(e)).at(-1);
    const carried = context === undefined ? [] : [...context.data.shown, ...context.data.left];
    expect(carried.map((n) => n.eventId)).toEqual(eventIds.slice(shown.length, replaced));
    expectNoSummaryRequest(k);
  });

  test("All four parts over their share at once", async () => {
    const k = await start([]);
    k.unlink();
    const asked: string[] = [];
    for (let i = 0; i < 12; i += 1) {
      const { id } = await k.post(`ask-${i} ${"y".repeat(3000)}`, `q${i}`);
      const question = await k.linked.askClarification(P1, {
        messageId: id,
        question: `Where does ${i} go?`,
        choices: [{ decision: "shape", title: "Login limits" }, { decision: "reply" }],
      });
      expect(question.ok).toBe(true);
      await k.chat.markSubmitted(P1, id, 1);
      asked.push(id);
    }
    for (let i = 0; i < 60; i += 1) {
      const text = `line-${i} ${"z".repeat(190)}`;
      await k.linked.postOrchestratorMessage({ projectId: P1, text, key: `o${i}` });
    }
    const unrouted: string[] = [];
    for (let i = 0; i < 6; i += 1) {
      unrouted.push((await k.post(`start-${i} ${"x".repeat(19_990)}`, `k${i}`)).id);
    }
    k.model.faux.setResponses([
      ...bigRounds(5),
      async () => {
        for (let i = 0; i < 200; i += 1) {
          await k.runtime.notice(P1, {
            eventId: `e${i}`,
            type: "change.phase-entered",
            ids: { change: "c1", phase: "p".repeat(120) },
          });
        }
        return bigRound() as ReturnType<typeof fauxAssistantMessage>;
      },
      ...Array.from({ length: 6 }, answer),
    ]);
    k.link.fill(k.runtime);
    await k.linked.start();
    const written = await summaries(await idle(k));
    const summary =
      written.find((text) => unrouted.every((id) => text.includes(`User message ${id}:`))) ?? "";

    const sources = ["unrouted-messages", "notices", "open-questions", "recent-conversation"];
    const blocks = [...summary.matchAll(/<data source="([^"]+)">[\s\S]*?<\/data>/g)];
    expect(blocks.map((block) => block[1])).toEqual(sources);
    const [unroutedSize, noticesSize, questionsSize, conversationSize] = blocks.map((block) =>
      estimateTokens(block[0]),
    );
    expect(unroutedSize).toBeLessThanOrEqual(UNROUTED_SHARE);
    expect(noticesSize).toBeLessThanOrEqual(NOTICE_SHARE);
    expect(questionsSize).toBeLessThanOrEqual(QUESTION_SHARE);
    expect(conversationSize).toBeLessThanOrEqual(
      SUMMARY_SHARE - (unroutedSize ?? 0) - (noticesSize ?? 0) - (questionsSize ?? 0),
    );
    expect(estimateTokens(summary)).toBeLessThanOrEqual(SUMMARY_SHARE);
    expect(summary).toContain("more notices are not shown");
    expect(summary).toContain("line-59 ");
    expect(summary).not.toContain("line-0 ");
    expect(summary).toContain("more open questions are not shown");
    expect(summary).toContain("Where does 11 go?");
    expect(summary).toContain(`message ${asked.at(-1)}: ask-11`);
    for (const id of unrouted) expect(summary).toContain(`User message ${id}:`);
    expectNoSummaryRequest(k);
  });
});
