import { afterEach, describe, expect, test } from "bun:test";
import { domainError, err, idOf } from "@livespec/contracts";
import { formatChip } from "@livespec/references";
import { ANSWER_REDIRECT_REASON } from "../../src/domain/texts.ts";
import { createMessageLock } from "../../src/server/message-lock.ts";
import { createOrchestratorService } from "../../src/server/orchestrator-service.ts";
import type { RedirectTarget } from "../../src/domain/clarification.ts";
import { routeMessage } from "../../src/server/tools/route-message.ts";
import { P1, P2, setupOrchestrator, type OrchestratorTestbed } from "../testing/testbed.ts";

let current: OrchestratorTestbed | undefined;
const setup = async () => (current = await setupOrchestrator());
afterEach(() => current?.dispose());

const must = <T>(r: { ok: true; value: T } | { ok: false; error: { code: string } }): T => {
  if (!r.ok) throw new Error(`unexpected ${r.error.code}`);
  return r.value;
};
const code = (r: { ok: boolean; error?: { code: string } }) => (r.ok ? "ok" : r.error?.code);
const change = (id: string): RedirectTarget => ({
  decision: "attach",
  changeId: idOf("change", id),
});
const newShaping = (title: string): RedirectTarget => ({ decision: "shape", title });

/** Posts user messages up to `msg-<n>`, the last one `text`; returns its id. */
async function post(s: OrchestratorTestbed, n: number, text = "hello"): Promise<string> {
  let last = "";
  for (let i = 1; i <= n; i += 1) {
    const m = must(
      await s.service.postUserMessage({
        projectId: P1,
        text: i === n ? text : `filler ${i}`,
        key: `k${i}`,
      }),
    );
    last = m.id;
  }
  return last;
}
const route = async (s: OrchestratorTestbed, id: string, routing: Record<string, unknown>) =>
  must(
    await s.routing.record({
      projectId: P1,
      messageId: id,
      routing,
      reason: "r",
      evidence: ["hello"],
    }),
  );
const current_ = async (s: OrchestratorTestbed, id: string) =>
  must(await s.routing.get(P1, id)).current;
const inputsOf = (s: OrchestratorTestbed, session: string) =>
  s.queue.list({ sessionId: idOf("session", session) });

describe("redirectMessage refusals", () => {
  test("Message without routing is refused", async () => {
    const s = await setup();
    const id = await post(s, 1);
    expect(code(await s.service.redirectMessage(P1, id, { decision: "reply" }))).toBe(
      "routing-not-found",
    );
  });

  test("Orchestrator message is refused", async () => {
    const s = await setup();
    const m = must(
      await s.service.postOrchestratorMessage({ projectId: P1, text: "hi", key: "o1" }),
    );
    expect(code(await s.service.redirectMessage(P1, m.id, { decision: "reply" }))).toBe(
      "message-not-found",
    );
  });

  test("A message of another project is refused", async () => {
    const s = await setup();
    const id = await post(s, 1);
    await route(s, id, { decision: "reply" });
    expect(code(await s.service.redirectMessage(P2, id, { decision: "reply" }))).toBe(
      "message-not-found",
    );
  });

  test("Closed change is refused", async () => {
    const s = await setup();
    const id = await post(s, 1);
    await route(s, id, { decision: "reply" });
    const c = s.changes.add({ id: "c9", projectId: P1, stage: "closed" });
    expect(code(await s.service.redirectMessage(P1, id, change(c)))).toBe("change-closed");
    expect((await current_(s, id)).decision).toBe("reply");
  });

  test("An invalid Shaping title is refused and stores nothing", async () => {
    const s = await setup();
    const id = await post(s, 1);
    await route(s, id, { decision: "reply" });
    for (const title of ["", "   ", "x".repeat(121)]) {
      expect(code(await s.service.redirectMessage(P1, id, newShaping(title)))).toBe(
        "invalid-routing",
      );
    }
    expect(s.shapings.all()).toHaveLength(0);
    expect((await current_(s, id)).decision).toBe("reply");
    expect(await s.queue.list({ projectId: P1 })).toHaveLength(0);
  });

  test("Unknown targets are refused", async () => {
    const s = await setup();
    const id = await post(s, 1);
    await route(s, id, { decision: "reply" });
    const foreign = s.changes.add({ id: "c8", projectId: P2, stage: "started", mainSession: "s8" });
    expect(code(await s.service.redirectMessage(P1, id, change(foreign)))).toBe("change-not-found");
    const opened = must(
      await s.shapings.open({
        projectId: P1,
        title: "x",
        sources: [{ kind: "message", messageId: "msg-0", version: "1" }],
        key: "x",
      }),
    );
    s.shapings.close(opened.id);
    expect(
      code(await s.service.redirectMessage(P1, id, { decision: "shape", shapingId: opened.id })),
    ).toBe("shaping-not-found");
    expect((await current_(s, id)).decision).toBe("reply");
    expect(await s.queue.list({ projectId: P1 })).toHaveLength(0);
  });
});

describe("redirectMessage to the same target", () => {
  test("Same change changes nothing", async () => {
    const s = await setup();
    const c1 = s.changes.add({ id: "c1", projectId: P1, stage: "started", mainSession: "s1" });
    const id = await post(s, 6);
    await route(s, id, { decision: "attach", changeId: c1 });
    const record = must(await s.service.redirectMessage(P1, id, change("c1")));
    expect(record.redirects).toEqual([]);
    expect(await inputsOf(s, "s1")).toHaveLength(0);
  });

  test("A message once a source of a Shaping is not equal to shape of it", async () => {
    const s = await setup();
    const c1 = s.changes.add({ id: "c1", projectId: P1, stage: "started", mainSession: "s1" });
    const id = await post(s, 7);
    await route(s, id, { decision: "attach", changeId: c1 });
    const sh = must(
      await s.shapings.open({
        projectId: P1,
        title: "old",
        sources: [{ kind: "message", messageId: id, version: "1" }],
        key: "old",
      }),
    );
    const record = must(
      await s.service.redirectMessage(P1, id, { decision: "shape", shapingId: sh.id }),
    );
    expect(record.current.decision).toBe("shape");
    expect(record.redirects).toHaveLength(1);
  });

  test("A current shape holding the message is the same target", async () => {
    const s = await setup();
    const id = await post(s, 1);
    await route(s, id, { decision: "shape" });
    const sh = must(
      await s.shapings.open({
        projectId: P1,
        title: "t",
        sources: [{ kind: "message", messageId: id, version: "1" }],
        key: "t",
      }),
    );
    expect(
      must(await s.service.redirectMessage(P1, id, { decision: "shape", shapingId: sh.id }))
        .redirects,
    ).toEqual([]);
    expect(must(await s.service.redirectMessage(P1, id, newShaping("Anything"))).redirects).toEqual(
      [],
    );
    expect(s.shapings.all()).toHaveLength(1);
  });

  test("Handed-back message back to its change", async () => {
    const s = await setup();
    const c1 = s.changes.add({ id: "c1", projectId: P1, stage: "started", mainSession: "s1" });
    const id = await post(s, 11);
    await route(s, id, { decision: "attach", changeId: c1 });
    must(await s.service.handBack(P1, id, "needs a new change"));
    expect(await s.chat.isHandedBack(P1, id, 2)).toBe(true);
    const record = must(await s.service.redirectMessage(P1, id, change("c1")));
    expect(record.redirects).toHaveLength(1);
    const inputs = await inputsOf(s, "s1");
    expect(inputs.map((i) => i.idempotencyKey)).toEqual([`chat:p1:${id}:2:c1`]);
    expect(await s.chat.isHandedBack(P1, id, 3)).toBe(false);
  });

  test("Replayed redirect to a new Shaping", async () => {
    const s = await setup();
    const id = await post(s, 8);
    await route(s, id, { decision: "reply" });
    must(await s.service.redirectMessage(P1, id, newShaping("Per-user limits")));
    const again = must(await s.service.redirectMessage(P1, id, newShaping("Per-user limits")));
    expect(s.shapings.all().map((x) => x.title)).toEqual(["Per-user limits"]);
    expect(again.redirects).toHaveLength(1);
  });
});

describe("redirectMessage effects", () => {
  test("Redirect a reply to a started change", async () => {
    const s = await setup();
    s.changes.add({ id: "c1", projectId: P1, stage: "started", mainSession: "s1" });
    const id = await post(s, 3, "do the thing");
    await route(s, id, { decision: "reply" });
    must(await s.service.redirectMessage(P1, id, change("c1")));
    const inputs = await inputsOf(s, "s1");
    expect(inputs.map((i) => [i.class, i.text, i.idempotencyKey])).toEqual([
      ["instruction", "do the thing", "chat:p1:msg-3:2:c1"],
    ]);
    expect(await current_(s, id)).toMatchObject({ decision: "attach", changeId: "c1" });
  });

  test("Redirect to a change not started", async () => {
    const s = await setup();
    const c2 = s.changes.add({ id: "c2", projectId: P1, stage: "not-started" });
    const id = await post(s, 4, "also this");
    await route(s, id, { decision: "reply" });
    must(await s.service.redirectMessage(P1, id, change("c2")));
    expect(s.changes.notesOf(c2).at(-1)).toBe("also this");
    expect(await current_(s, id)).toMatchObject({ decision: "attach", changeId: "c2" });
  });

  test("Redirect to a new Shaping", async () => {
    const s = await setup();
    const c1 = s.changes.add({ id: "c1", projectId: P1, stage: "started", mainSession: "s1" });
    const id = await post(s, 5);
    await route(s, id, { decision: "attach", changeId: c1 });
    must(await s.service.redirectMessage(P1, id, newShaping("Per-user limits")));
    const [shaping] = s.shapings.all();
    expect(shaping?.title).toBe("Per-user limits");
    expect(s.shapings.sourcesOf(idOf("shaping", shaping?.id ?? ""))).toEqual([
      { kind: "message", messageId: "msg-5", version: "1", content: "hello" },
    ]);
    expect((await current_(s, id)).decision).toBe("shape");
    expect(await inputsOf(s, "s1")).toHaveLength(0);
  });

  test("Redirect uses the redirect key of the attempt", async () => {
    const s = await setup();
    const id = await post(s, 5);
    await route(s, id, { decision: "reply" });
    let keys: string[] = [];
    const open = s.shapings.open;
    s.shapings.open = async (input) => {
      keys = [...keys, input.key];
      return open(input);
    };
    must(await s.service.redirectMessage(P1, id, newShaping("T")));
    expect(keys).toEqual(["redirect:p1:msg-5:2:e632b7095b0bf32c"]);
  });

  test("Redirect to an open Shaping", async () => {
    const s = await setup();
    const id = await post(s, 9);
    await route(s, id, { decision: "reply" });
    const sh = must(
      await s.shapings.open({
        projectId: P1,
        title: "t",
        sources: [{ kind: "message", messageId: "msg-0", version: "1" }],
        key: "t",
      }),
    );
    must(await s.service.redirectMessage(P1, id, { decision: "shape", shapingId: sh.id }));
    expect(s.shapings.sourcesOf(sh.id)).toContainEqual(
      expect.objectContaining({ kind: "message", messageId: "msg-9" }),
    );
    expect((await current_(s, id)).decision).toBe("shape");
  });
});

describe("redirectMessage to a Shaping with an issue", () => {
  const chip = formatChip("#12", { kind: "issue", id: "12", version: 1 });

  test("Redirect to a Shaping carries the issue", async () => {
    const s = await setup();
    s.forge.setIssue(12, { title: "Per-IP cap", body: "Limit requests per IP" });
    const id = await post(s, 1, `hello ${chip}`);
    await route(s, id, { decision: "reply" });
    must(await s.service.redirectMessage(P1, id, newShaping("Rate limits")));
    const [shaping] = s.shapings.all();
    const sources = s.shapings.sourcesOf(shaping?.id ?? idOf("shaping", "none"));
    expect(sources).toMatchObject([
      { kind: "message", messageId: id },
      { kind: "issue", number: 12, content: "Limit requests per IP" },
    ]);
    expect(sources.map((x) => x.tags)).toEqual([undefined, undefined]);
  });

  test("Redirect to a Shaping while the forge fails", async () => {
    const s = await setup();
    s.forge.refuse("unavailable");
    const id = await post(s, 1, `hello ${chip}`);
    await route(s, id, { decision: "reply" });
    expect(code(await s.service.redirectMessage(P1, id, newShaping("Rate limits")))).toBe(
      "unavailable",
    );
    expect(s.shapings.all()).toEqual([]);
    expect((await current_(s, id)).decision).toBe("reply");
  });
});

describe("redirectMessage to an answer", () => {
  const submissionsOf = (s: OrchestratorTestbed, id: string) =>
    s.conversation.submissions.filter((x) => x.messageId === id);

  test("Redirect to reply", async () => {
    const s = await setup();
    const c1 = s.changes.add({ id: "c1", projectId: P1, stage: "started", mainSession: "s1" });
    const id = await post(s, 10);
    await route(s, id, { decision: "attach", changeId: c1 });
    must(await s.service.redirectMessage(P1, id, { decision: "reply" }));
    expect((await current_(s, id)).decision).toBe("reply");
    expect(await s.chat.isHandedBack(P1, id, 3)).toBe(true);
    expect(submissionsOf(s, id).at(-1)).toEqual({
      projectId: P1,
      messageId: id,
      attempt: 3,
      note: ANSWER_REDIRECT_REASON,
    });
  });

  test("Thread message redirected to reply", async () => {
    const s = await setup();
    const c1 = s.changes.add({ id: "c1", projectId: P1, stage: "started", mainSession: "s1" });
    const m = must(
      await s.service.postUserMessage({
        projectId: P1,
        text: "in thread",
        thread: { kind: "change", id: c1 },
        key: "t1",
      }),
    );
    must(await s.service.redirectMessage(P1, m.id, { decision: "reply" }));
    expect((await current_(s, m.id)).decision).toBe("reply");
    expect(submissionsOf(s, m.id)).toEqual([
      { projectId: P1, messageId: m.id, attempt: 3, note: ANSWER_REDIRECT_REASON },
    ]);
  });

  test("Replayed answer redirect", async () => {
    const s = await setup();
    const c1 = s.changes.add({ id: "c1", projectId: P1, stage: "started", mainSession: "s1" });
    const id = await post(s, 10);
    await route(s, id, { decision: "attach", changeId: c1 });
    must(await s.service.redirectMessage(P1, id, { decision: "reply" }));
    const again = must(await s.service.redirectMessage(P1, id, { decision: "reply" }));
    expect(again.redirects).toHaveLength(1);
    expect(submissionsOf(s, id).filter((x) => x.attempt === 3)).toHaveLength(1);
  });

  test("Stop between the redirect and the mark", async () => {
    const s = await setup();
    const c1 = s.changes.add({ id: "c1", projectId: P1, stage: "started", mainSession: "s1" });
    const id = await post(s, 12);
    await route(s, id, { decision: "attach", changeId: c1 });
    let armed = true;
    const chat = {
      ...s.chat,
      markHandedBack: (...args: Parameters<typeof s.chat.markHandedBack>) => {
        if (armed) {
          armed = false;
          throw new Error("stopped");
        }
        return s.chat.markHandedBack(...args);
      },
    };
    const first = createOrchestratorService({ ...s.deps, chat });
    await expect(first.redirectMessage(P1, id, { decision: "reply" })).rejects.toThrow("stopped");
    expect(await s.chat.isHandedBack(P1, id, 3)).toBe(false);
    const record = must(await s.service.redirectMessage(P1, id, { decision: "reply" }));
    expect(record.redirects).toHaveLength(1);
    expect(await s.chat.isHandedBack(P1, id, 3)).toBe(true);
    expect(submissionsOf(s, id).filter((x) => x.attempt === 3)).toHaveLength(1);
  });

  test("Answer completed twice at once", async () => {
    const s = await setup();
    const c1 = s.changes.add({ id: "c1", projectId: P1, stage: "started", mainSession: "s1" });
    const id = await post(s, 13);
    await route(s, id, { decision: "attach", changeId: c1 });
    must(await s.routing.redirect(P1, id, { decision: "reply" }));
    const bothArrived = Promise.withResolvers<void>();
    let arrived = 0;
    const chat = {
      ...s.chat,
      markHandedBack: async (...args: Parameters<typeof s.chat.markHandedBack>) => {
        arrived += 1;
        if (arrived === 2) bothArrived.resolve();
        await bothArrived.promise;
        return s.chat.markHandedBack(...args);
      },
    };
    // Each call has its own lock, so only the mark decides between them.
    const answerWithOwnLock = () =>
      createOrchestratorService({
        ...s.deps,
        chat,
        messageLock: createMessageLock(),
      }).redirectMessage(P1, id, { decision: "reply" });
    const results = await Promise.all([answerWithOwnLock(), answerWithOwnLock()]);
    expect(results.map((r) => must(r).redirects.length)).toEqual([1, 1]);
    expect(submissionsOf(s, id).filter((x) => x.attempt === 3)).toHaveLength(1);
  });

  test("Answer overtaken by a later redirect", async () => {
    const s = await setup();
    const c1 = s.changes.add({ id: "c1", projectId: P1, stage: "started", mainSession: "s1" });
    const id = await post(s, 14);
    await route(s, id, { decision: "attach", changeId: c1 });
    const chat = {
      ...s.chat,
      markHandedBack: async (...args: Parameters<typeof s.chat.markHandedBack>) => {
        must(await s.routing.redirect(P1, id, { decision: "reply" }));
        await s.chat.markHandedBack(P1, id, 4, s.deps.clock.now(), ANSWER_REDIRECT_REASON);
        return s.chat.markHandedBack(...args);
      },
    };
    const overtaken = createOrchestratorService({ ...s.deps, chat });
    const record = must(await overtaken.redirectMessage(P1, id, { decision: "reply" }));
    expect(record.redirects).toHaveLength(2);
    expect(submissionsOf(s, id).filter((x) => x.attempt === 3)).toHaveLength(0);
  });

  test("Answer redirect after a restart", async () => {
    const s = await setup();
    const id = await post(s, 2);
    await route(s, id, { decision: "reply" });
    const failing = {
      ...s.conversation,
      submitMessage: async () => {
        throw new Error("link down");
      },
    };
    const down = createOrchestratorService({ ...s.deps, conversation: failing });
    must(await down.redirectMessage(P1, id, { decision: "reply" }));
    const before = submissionsOf(s, id).length;
    await s.service.start();
    const after = submissionsOf(s, id).slice(before);
    expect(after).toEqual([
      { projectId: P1, messageId: id, attempt: 2, note: ANSWER_REDIRECT_REASON },
    ]);
    await s.service.start();
    expect(submissionsOf(s, id).slice(before)).toHaveLength(1);
  });
});

describe("redirect when the routing log fails", () => {
  test("A store failure is returned", async () => {
    const s = await setup();
    const id = await post(s, 1);
    const down = createOrchestratorService({
      ...s.deps,
      routing: { ...s.deps.routing, get: async () => err(domainError("store-failed", "down")) },
    });
    expect(code(await down.redirectMessage(P1, id, { decision: "reply" }))).toBe("store-failed");
  });
});

describe("redirectMessage and the named issues", () => {
  const chip = formatChip("#12", { kind: "issue", id: "12", version: 1 });
  const TEXT = `hello ${chip}`;
  const linked = async (s: OrchestratorTestbed) =>
    Object.fromEntries(await s.routing.changeIssues(P1)) as Record<string, readonly number[]>;
  const open = (s: OrchestratorTestbed, id: string) =>
    s.changes.add({ id, projectId: P1, stage: "started", mainSession: `s-${id}` });
  const close = (s: OrchestratorTestbed, id: string) =>
    s.changes.add({ id, projectId: P1, stage: "closed" });
  /** A message with the chip of issue 12, routed to `routing`. */
  async function routed(s: OrchestratorTestbed, routing: Record<string, unknown>) {
    s.forge.setIssue(12, { title: "Per-IP cap", body: "Limit requests per IP" });
    const id = await post(s, 1, TEXT);
    await route(s, id, routing);
    return id;
  }
  const attachedC1 = { decision: "attach", changeId: "c1", issues: [12] };

  test("User redirect keeps the named issues", async () => {
    const s = await setup();
    open(s, "c1");
    const id = await routed(s, { decision: "reply", issues: [12] });
    must(await s.service.redirectMessage(P1, id, change("c1")));
    expect(await linked(s)).toEqual({ c1: [12] });
  });

  test("Named issues survive an answer", async () => {
    const s = await setup();
    open(s, "c1");
    open(s, "c2");
    const id = await routed(s, attachedC1);
    must(await s.service.redirectMessage(P1, id, { decision: "reply" }));
    expect((await current_(s, id)).issues).toEqual([12]);
    must(
      await routeMessage(s.deps, P1, {
        messageId: id,
        decision: "reply",
        reason: "answered",
        evidence: ["hello"],
      }),
    );
    must(await s.service.redirectMessage(P1, id, change("c2")));
    expect(await linked(s)).toEqual({ c2: [12] });
  });

  test("an empty list stays empty across redirects", async () => {
    const s = await setup();
    open(s, "c1");
    const id = await routed(s, { decision: "reply", issues: [] });
    must(await s.service.redirectMessage(P1, id, change("c1")));
    expect((await current_(s, id)).issues).toEqual([]);
    must(await s.service.redirectMessage(P1, id, { decision: "reply" }));
    expect((await current_(s, id)).issues).toEqual([]);
  });

  test("Redirect takes the link back", async () => {
    const s = await setup();
    open(s, "c1");
    const id = await routed(s, attachedC1);
    must(await s.service.redirectMessage(P1, id, newShaping("Rate limits")));
    expect(await linked(s)).toEqual({});
    expect((await current_(s, id)).issues).toEqual([12]);
  });

  test("A closed change keeps its links", async () => {
    const s = await setup();
    open(s, "c2");
    const id = await routed(s, attachedC1);
    close(s, "c1");
    must(await s.service.redirectMessage(P1, id, change("c2")));
    expect(await linked(s)).toEqual({ c1: [12], c2: [12] });
  });

  test("a closed change keeps its links when the new target is not started", async () => {
    const s = await setup();
    s.changes.add({ id: "c2", projectId: P1, stage: "not-started" });
    const id = await routed(s, attachedC1);
    close(s, "c1");
    must(await s.service.redirectMessage(P1, id, change("c2")));
    expect(await linked(s)).toEqual({ c1: [12], c2: [12] });
  });

  test("a closed change keeps its links when redirected to an answer or a Shaping", async () => {
    for (const target of [{ decision: "reply" }, newShaping("Rate limits")] as const) {
      const s = await setup();
      const id = await routed(s, attachedC1);
      close(s, "c1");
      must(await s.service.redirectMessage(P1, id, target));
      expect(await linked(s)).toEqual({ c1: [12] });
      await s.dispose();
      current = undefined;
    }
  });

  test("a closed change keeps its links when the orchestrator routes a handed-back message", async () => {
    for (const stage of ["started", "not-started"] as const) {
      const s = await setup();
      s.changes.add({ id: "c2", projectId: P1, stage, mainSession: "s2" });
      const id = await routed(s, attachedC1);
      must(await s.service.handBack(P1, id, "no"));
      close(s, "c1");
      must(
        await routeMessage(s.deps, P1, {
          messageId: id,
          decision: "attach",
          target: "ref:change/c2@1",
          reason: "r",
          evidence: ["hello"],
        }),
      );
      expect(await linked(s)).toEqual({ c1: [12], c2: [12] });
      await s.dispose();
      current = undefined;
    }
  });

  test("User shapes an issue the orchestrator set aside", async () => {
    const s = await setup();
    const id = await routed(s, { decision: "reply", issues: [] });
    must(await s.service.redirectMessage(P1, id, newShaping("Rate limits")));
    const [shaping] = s.shapings.all();
    expect(s.shapings.sourcesOf(shaping?.id ?? idOf("shaping", "none"))).toMatchObject([
      { kind: "message" },
      { kind: "issue", number: 12 },
    ]);
    expect((await current_(s, id)).issues).toEqual([]);
  });

  test("a user redirect to a Shaping uses the stored list", async () => {
    const s = await setup();
    const other = formatChip("#7", { kind: "issue", id: "7", version: 1 });
    s.forge.setIssue(12, { title: "a", body: "" });
    s.forge.setIssue(7, { title: "b", body: "" });
    const id = await post(s, 1, `hello ${chip} like ${other}`);
    await route(s, id, { decision: "reply", issues: [12] });
    must(await s.service.redirectMessage(P1, id, newShaping("Rate limits")));
    const [shaping] = s.shapings.all();
    expect(s.shapings.sourcesOf(shaping?.id ?? idOf("shaping", "none"))).toMatchObject([
      { kind: "message" },
      { kind: "issue", number: 12 },
      { kind: "reference", ref: "issue/7" },
    ]);
  });

  test("Routed back to the same Shaping", async () => {
    const s = await setup();
    open(s, "c1");
    s.forge.setIssue(12, { title: "a", body: "" });
    const id = await post(s, 1, TEXT);
    must(
      await routeMessage(s.deps, P1, {
        messageId: id,
        decision: "shape",
        title: "Rate limits",
        issues: [],
        reason: "r",
        evidence: ["hello"],
      }),
    );
    const sh = s.shapings.all()[0]?.id ?? idOf("shaping", "none");
    expect(s.shapings.sourcesOf(sh).map((x) => x.kind)).toEqual(["message", "reference"]);
    must(await s.service.redirectMessage(P1, id, change("c1")));
    must(await s.service.redirectMessage(P1, id, { decision: "shape", shapingId: sh }));
    expect(s.shapings.sourcesOf(sh)).toContainEqual(
      expect.objectContaining({ kind: "issue", number: 12 }),
    );
  });
});

describe("redirectMessage while a question is open", () => {
  const reply: RedirectTarget = { decision: "reply" };
  async function asked(s: OrchestratorTestbed) {
    s.changes.add({ id: "c1", projectId: P1, stage: "started", mainSession: "s1" });
    const id = await post(s, 1);
    const question = must(
      await s.service.askClarification(P1, {
        messageId: id,
        question: "Where should this go?",
        choices: [change("c1"), reply],
      }),
    );
    return { id, question: question.id };
  }
  const settledOf = async (s: OrchestratorTestbed, question: string) =>
    (await s.chat.get(P1, question))?.question?.settled;

  test("Redirect while a pick is applied", async () => {
    const s = await setup();
    const { id, question } = await asked(s);
    const enqueuing = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const inputs: typeof s.deps.inputs = {
      ...s.deps.inputs,
      enqueue: async (...args) => {
        enqueuing.resolve();
        await release.promise;
        return s.deps.inputs.enqueue(...args);
      },
    };
    const service = createOrchestratorService({ ...s.deps, inputs });
    const pick = service.answerQuestion(P1, question, 0);
    await enqueuing.promise;
    const redirect = service.redirectMessage(P1, id, newShaping("Per-user limits"));
    release.resolve();
    must(await pick);
    expect(must(await redirect).redirects.map((x) => x.decision)).toEqual(["attach", "shape"]);
    expect(await settledOf(s, question)).toEqual({ target: change("c1"), by: "user", done: true });
  });

  test("Answer while a question is open", async () => {
    const s = await setup();
    const { id, question } = await asked(s);
    const before = s.conversation.submissions.length;
    const record = must(await s.service.redirectMessage(P1, id, reply));
    expect(record.routing.decision).toBe("reply");
    expect(record.redirects.map((x) => x.decision)).toEqual(["reply"]);
    expect(s.conversation.submissions.slice(before)).toEqual([
      { projectId: P1, messageId: id, attempt: 3, note: ANSWER_REDIRECT_REASON },
    ]);
    expect(await settledOf(s, question)).toEqual({ target: reply, by: "user", done: true });
  });
});
