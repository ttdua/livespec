import { afterEach, describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { P1, setupOrchestrator, type OrchestratorTestbed } from "../testing/testbed.ts";
import type { PageOf, PendingCursor } from "../ports.ts";
import { markRoutedFromLog } from "./routed-marker.ts";
import { forEachPage, SWEEP_PAGE } from "./sweep.ts";
import { routeMessage } from "./tools/route-message.ts";

let current: OrchestratorTestbed | undefined;
const setup = async () => (current = await setupOrchestrator());
afterEach(() => current?.dispose());

const must = <T>(r: { ok: true; value: T } | { ok: false; error: { code: string } }): T => {
  if (!r.ok) throw new Error(`unexpected ${r.error.code}`);
  return r.value;
};

const candidates = async (s: OrchestratorTestbed) =>
  (await s.chat.routingCandidates(P1, { limit: SWEEP_PAGE })).items.map((i) => i.id);
const pendingReplies = async (s: OrchestratorTestbed) =>
  (await s.chat.pendingThreadRepliesPage({ limit: SWEEP_PAGE })).items.map((m) => m.id);

describe("forEachPage", () => {
  test("reads pages until one has no next and handles each in order", async () => {
    const pages: PageOf<number>[] = [
      { items: [1, 2], next: { projectId: P1, seq: 2 } },
      { items: [3, 4], next: { projectId: P1, seq: 4 } },
      { items: [5] },
    ];
    const seen: (PendingCursor | undefined)[] = [];
    const handled: (readonly number[])[] = [];
    await forEachPage(
      async (after) => {
        seen.push(after);
        return pages[seen.length - 1] ?? { items: [] };
      },
      async (items) => void handled.push(items),
    );
    expect(seen).toEqual([undefined, { projectId: P1, seq: 2 }, { projectId: P1, seq: 4 }]);
    expect(handled).toEqual([[1, 2], [3, 4], [5]]);
  });

  test("an empty page is not handed over", async () => {
    const handled: unknown[] = [];
    await forEachPage(
      async () => ({ items: [] }),
      async (items) => void handled.push(items),
    );
    expect(handled).toEqual([]);
  });
});

describe("routing writes mark the message routed", () => {
  test("a thread reply under a started change", async () => {
    const s = await setup();
    const c1 = s.changes.add({ id: "c1", projectId: P1, stage: "started", mainSession: "s1" });
    const m = must(
      await s.service.postUserMessage({
        projectId: P1,
        text: "hi",
        thread: { kind: "change", id: c1 },
        key: "k1",
      }),
    );
    expect(await pendingReplies(s)).not.toContain(m.id);
    await s.chat.markSubmitted(P1, m.id, 1);
    expect(await candidates(s)).not.toContain(m.id);
  });

  test("a thread reply under a change not started", async () => {
    const s = await setup();
    const c2 = s.changes.add({ id: "c2", projectId: P1, stage: "not-started" });
    const m = must(
      await s.service.postUserMessage({
        projectId: P1,
        text: "more",
        thread: { kind: "change", id: c2 },
        key: "k1",
      }),
    );
    expect(await pendingReplies(s)).not.toContain(m.id);
    await s.chat.markSubmitted(P1, m.id, 1);
    expect(await candidates(s)).not.toContain(m.id);
  });

  test("a thread reply in a Shaping", async () => {
    const s = await setup();
    const sh = must(
      await s.shapings.open({
        projectId: P1,
        title: "t",
        sources: [{ kind: "message", messageId: "msg-0", version: "1" }],
        key: "k",
      }),
    );
    const m = must(
      await s.service.postUserMessage({
        projectId: P1,
        text: "also",
        thread: { kind: "shaping", id: sh.id },
        key: "k1",
      }),
    );
    expect(await pendingReplies(s)).not.toContain(m.id);
    await s.chat.markSubmitted(P1, m.id, 1);
    expect(await candidates(s)).not.toContain(m.id);
  });

  test("the fallback record and its redirect", async () => {
    const s = await setup();
    const m = must(await s.service.postUserMessage({ projectId: P1, text: "q", key: "k1" }));
    expect(await candidates(s)).toEqual([m.id]);
    must(await s.service.routeFallback(P1, m.id, "run failed"));
    expect(await candidates(s)).toEqual([]);
    await s.chat.markHandedBack(P1, m.id, 2, s.clock.now(), "r");
    await s.chat.markSubmitted(P1, m.id, 2);
    expect(await candidates(s)).toEqual([m.id]);
    must(await s.service.routeFallback(P1, m.id, "run failed"));
    expect(await candidates(s)).toEqual([]);
  });

  test("route_message record, redirect and not-started attach", async () => {
    const s = await setup();
    const c2 = s.changes.add({ id: "c2", projectId: P1, stage: "not-started" });
    const a = must(await s.service.postUserMessage({ projectId: P1, text: "alpha", key: "ka" }));
    const b = must(await s.service.postUserMessage({ projectId: P1, text: "beta", key: "kb" }));
    expect(await candidates(s)).toEqual([a.id, b.id]);
    must(
      await routeMessage(s.deps, P1, {
        messageId: a.id,
        decision: "reply",
        reason: "r",
        evidence: ["alpha"],
      }),
    );
    must(
      await routeMessage(s.deps, P1, {
        messageId: b.id,
        decision: "attach",
        reason: "r",
        evidence: ["beta"],
        target: `ref:change/${c2}@1`,
      }),
    );
    expect(await candidates(s)).toEqual([]);
    await s.chat.markHandedBack(P1, a.id, 2, s.clock.now(), "r");
    await s.chat.markSubmitted(P1, a.id, 2);
    expect(await candidates(s)).toEqual([a.id]);
    must(
      await routeMessage(s.deps, P1, {
        messageId: a.id,
        decision: "reply",
        reason: "r",
        evidence: ["alpha"],
      }),
    );
    expect(await candidates(s)).toEqual([]);
  });

  test("a user redirect", async () => {
    const s = await setup();
    const m = must(await s.service.postUserMessage({ projectId: P1, text: "q", key: "k1" }));
    await s.chat.markSubmitted(P1, m.id, 1);
    must(await s.service.routeFallback(P1, m.id, "r"));
    const c1 = s.changes.add({ id: "c1", projectId: P1, stage: "started", mainSession: "s1" });
    must(await s.service.redirectMessage(P1, m.id, { decision: "attach", changeId: c1 }));
    expect(await candidates(s)).toEqual([]);
    // handed back at the redirected attempt 3, resubmitted: a candidate until a record follows
    await s.chat.markHandedBack(P1, m.id, 3, s.clock.now(), "r");
    await s.chat.markSubmitted(P1, m.id, 3);
    expect(await candidates(s)).toEqual([m.id]);
    must(await s.service.redirectMessage(P1, m.id, { decision: "reply" }));
    expect((await candidates(s)).includes(m.id)).toBe(true); // reply answers: handed back at 4
  });

  test("a hand-back marks the record it holds", async () => {
    const s = await setup();
    const c1 = s.changes.add({ id: "c1", projectId: P1, stage: "started", mainSession: "s1" });
    const m = must(await s.service.postUserMessage({ projectId: P1, text: "q", key: "k1" }));
    must(
      await s.routing.record({
        projectId: P1,
        messageId: m.id,
        routing: { decision: "attach", changeId: c1 },
        reason: "r",
        evidence: ["q"],
      }),
    );
    must(await s.service.handBack(P1, m.id, "why"));
    // routed at 2 and handed back at 2: a candidate until the redirect raises the attempt
    expect(await candidates(s)).toEqual([m.id]);
  });
});

describe("markRoutedFromLog", () => {
  test("marks the messages the log has a record for and returns their ids", async () => {
    const s = await setup();
    const a = must(await s.service.postUserMessage({ projectId: P1, text: "a", key: "ka" }));
    const b = must(await s.service.postUserMessage({ projectId: P1, text: "b", key: "kb" }));
    must(
      await s.routing.record({
        projectId: P1,
        messageId: a.id,
        routing: { decision: "reply" },
        reason: "r",
        evidence: ["a"],
      }),
    );
    expect(await candidates(s)).toEqual([a.id, b.id]);
    const found = await markRoutedFromLog(s.deps, P1, [a.id, b.id]);
    expect([...found]).toEqual([a.id]);
    expect(await candidates(s)).toEqual([b.id]);
  });

  test("no ids, no query", async () => {
    const s = await setup();
    s.storeQueries.reset();
    expect((await markRoutedFromLog(s.deps, P1, [])).size).toBe(0);
    expect(s.storeQueries.count).toBe(0);
    expect(idOf("project", "p1")).toBe(P1);
  });
});
