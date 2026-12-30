import { afterEach, describe, expect, test } from "bun:test";
import { domainError, err, idOf } from "@livespec/contracts";
import { formatChip } from "@livespec/references";
import { createOrchestratorService } from "../../src/server/orchestrator-service.ts";
import { P1, setupOrchestrator, type OrchestratorTestbed } from "../testing/testbed.ts";
import { forward } from "../../src/server/forward.ts";
import { resumePending } from "../../src/server/thread.ts";
import { routeMessage } from "../../src/server/tools/route-message.ts";

let current: OrchestratorTestbed | undefined;
const setup = async () => (current = await setupOrchestrator());
afterEach(() => current?.dispose());

const must = <T>(r: { ok: true; value: T } | { ok: false; error: { code: string } }): T => {
  if (!r.ok) throw new Error(`unexpected ${r.error.code}`);
  return r.value;
};
const code = (r: { ok: boolean; error?: { code: string } }) => (r.ok ? "ok" : r.error?.code);

/** msg-1 posted, submitted, and routed `attach` to a started change c1 (session s1). */
async function attached(s: OrchestratorTestbed) {
  const c1 = s.changes.add({ id: "c1", projectId: P1, stage: "started", mainSession: "s1" });
  const m = must(await s.service.postUserMessage({ projectId: P1, text: "hello", key: "k1" }));
  const forwarded = must(
    await forward(s.deps, m, c1, { reason: "r", evidence: ["hello"], mode: "record" }),
  );
  must(
    await s.routing.record({
      projectId: P1,
      messageId: m.id,
      routing: { decision: "attach", changeId: c1, inputId: forwarded.inputId },
      reason: "r",
      evidence: ["hello"],
    }),
  );
  return { c1, m };
}

describe("hand-back", () => {
  test("Hand-back of a message not attached", async () => {
    const s = await setup();
    const m = must(await s.service.postUserMessage({ projectId: P1, text: "hello", key: "k1" }));
    expect(code(await s.service.handBack(P1, m.id, "why"))).toBe("not-attached");
    must(
      await s.routing.record({
        projectId: P1,
        messageId: m.id,
        routing: { decision: "reply" },
        reason: "r",
        evidence: ["hello"],
      }),
    );
    expect(code(await s.service.handBack(P1, m.id, "why"))).toBe("not-attached");
    expect(code(await s.service.handBack(P1, "msg-9", "why"))).toBe("message-not-found");
  });

  test("Handed-back message reaches the conversation again", async () => {
    const s = await setup();
    const { m } = await attached(s);
    expect(s.conversation.submissions).toEqual([{ projectId: P1, messageId: m.id, attempt: 1 }]);
    must(await s.service.handBack(P1, m.id, "needs a new change"));
    expect(s.conversation.submissions.at(-1)).toEqual({
      projectId: P1,
      messageId: m.id,
      attempt: 2,
      note: "needs a new change",
    });
    expect(await s.chat.isHandedBack(P1, m.id, 2)).toBe(true);
  });

  test("Handing back twice is refused", async () => {
    const s = await setup();
    const { m } = await attached(s);
    must(await s.service.handBack(P1, m.id, "needs a new change"));
    expect(code(await s.service.handBack(P1, m.id, "again"))).toBe("not-attached");
  });

  test("Hand-back from another change", async () => {
    const s = await setup();
    const { m, c1: c2 } = await attached(s);
    const other = idOf("change", "c2");
    expect(code(await s.service.handBack(P1, m.id, "why", other))).toBe("not-attached");
    expect(await s.chat.isHandedBack(P1, m.id, 2)).toBe(false);
    expect(s.conversation.submissions).toHaveLength(1);
    must(await s.service.handBack(P1, m.id, "why", c2));
    expect(s.conversation.submissions.at(-1)).toMatchObject({ messageId: m.id, attempt: 2 });
  });

  test("A blank reason is refused", async () => {
    const s = await setup();
    const { m } = await attached(s);
    expect(code(await s.service.handBack(P1, m.id, "  "))).toBe("invalid-message");
    expect(await s.chat.isHandedBack(P1, m.id, 2)).toBe(false);
  });

  test("An orchestrator message cannot be handed back", async () => {
    const s = await setup();
    const o = must(await s.service.postOrchestratorMessage({ projectId: P1, text: "x", key: "o" }));
    expect(code(await s.service.handBack(P1, o.id, "why"))).toBe("message-not-found");
  });

  test("Handed-back message after a restart", async () => {
    const s = await setup();
    const { m } = await attached(s);
    // marked, but the process stopped before the submission
    await s.chat.markHandedBack(P1, m.id, 2, s.clock.now(), "r");
    await resumePending(s.deps);
    expect(s.conversation.submissions.at(-1)).toMatchObject({ messageId: m.id, attempt: 2 });
    const before = s.conversation.submissions.length;
    await resumePending(s.deps);
    expect(s.conversation.submissions).toHaveLength(before);
  });

  test("Handed-back thread reply after a restart", async () => {
    const s = await setup();
    const c1 = s.changes.add({ id: "c1", projectId: P1, stage: "started", mainSession: "s1" });
    const m = must(
      await s.service.postUserMessage({
        projectId: P1,
        text: "use 429",
        thread: { kind: "change", id: c1 },
        key: "k1",
      }),
    );
    expect(s.conversation.submissions).toEqual([]);
    // handed back, and the process stopped before the resubmission
    await s.chat.markHandedBack(P1, m.id, 2, s.clock.now(), "needs a new change");
    await resumePending(s.deps);
    expect(s.conversation.submissions).toEqual([
      { projectId: P1, messageId: m.id, attempt: 2, note: "needs a new change" },
    ]);
    await resumePending(s.deps);
    expect(s.conversation.submissions).toHaveLength(1);
  });

  test("The reason survives a restart", async () => {
    const s = await setup();
    const { m } = await attached(s);
    await s.chat.markHandedBack(P1, m.id, 2, s.clock.now(), "needs a new change");
    await resumePending(s.deps);
    expect(s.conversation.submissions.at(-1)).toMatchObject({
      messageId: m.id,
      attempt: 2,
      note: "needs a new change",
    });
  });

  test("Two concurrent hand-backs: one wins, one is refused, one resubmission", async () => {
    const s = await setup();
    const { m } = await attached(s);
    const results = await Promise.all([
      s.service.handBack(P1, m.id, "first"),
      s.service.handBack(P1, m.id, "second"),
    ]);
    expect(results.map(code).toSorted((a, b) => String(a).localeCompare(String(b)))).toEqual([
      "not-attached",
      "ok",
    ]);
    expect(s.conversation.submissions.filter((x) => x.attempt === 2)).toHaveLength(1);
  });

  test("A hand-back beside a redirect to another change submits nothing for the old attempt", async () => {
    const s = await setup();
    const { m } = await attached(s);
    const c2 = s.changes.add({ id: "c2", projectId: P1, stage: "started", mainSession: "s2" });
    const redirecting = Promise.withResolvers<void>();
    const handingBack = Promise.withResolvers<void>();
    const inputs: typeof s.deps.inputs = {
      ...s.deps.inputs,
      enqueue: async (...args) => {
        redirecting.resolve();
        await handingBack.promise;
        return s.deps.inputs.enqueue(...args);
      },
    };
    const redirect = createOrchestratorService({ ...s.deps, inputs }).redirectMessage(P1, m.id, {
      decision: "attach",
      changeId: c2,
    });
    await redirecting.promise;
    // The hand-back has arrived when it waits for the lock, or, without one, when it marks.
    const messageLock: typeof s.deps.messageLock = (...args) => {
      handingBack.resolve();
      return s.deps.messageLock(...args);
    };
    const chat: typeof s.chat = {
      ...s.chat,
      markHandedBack: (...args) => {
        handingBack.resolve();
        return s.chat.markHandedBack(...args);
      },
    };
    const service = createOrchestratorService({ ...s.deps, chat, messageLock });
    await service.handBack(P1, m.id, "not ours");
    must(await redirect);
    expect(s.conversation.submissions.filter((x) => x.attempt === 2)).toEqual([]);
  });

  test("A redirect clears the mark", async () => {
    const s = await setup();
    const { m } = await attached(s);
    must(await s.service.handBack(P1, m.id, "needs a new change"));
    must(await s.routing.redirect(P1, m.id, { decision: "shape" }));
    expect(await s.chat.isHandedBack(P1, m.id, 3)).toBe(false);
  });
});

describe("hand-back when the routing log fails", () => {
  test("A store failure is not reported as not-attached", async () => {
    const s = await setup();
    const { m } = await attached(s);
    const down = createOrchestratorService({
      ...s.deps,
      routing: { ...s.deps.routing, get: async () => err(domainError("store-failed", "down")) },
    });
    expect(code(await down.handBack(P1, m.id, "why"))).toBe("store-failed");
    expect(await s.chat.isHandedBack(P1, m.id, 2)).toBe(false);
  });
});

describe("hand-back and issue links", () => {
  test("Hand-back keeps the link until the message is routed", async () => {
    const s = await setup();
    s.changes.add({ id: "c1", projectId: P1, stage: "started", mainSession: "s1" });
    s.changes.add({ id: "c2", projectId: P1, stage: "started", mainSession: "s2" });
    const chip = formatChip("#12", { kind: "issue", id: "12", version: 1 });
    const m = must(
      await s.service.postUserMessage({ projectId: P1, text: `fix ${chip}`, key: "k1" }),
    );
    const route = (target: string, issues?: number[]) =>
      routeMessage(s.deps, P1, {
        messageId: m.id,
        decision: "attach",
        target,
        reason: "r",
        evidence: ["fix"],
        ...(issues === undefined ? {} : { issues }),
      });
    const linked = async () => [...(await s.routing.changeIssues(P1)).keys()];
    must(await route("ref:change/c1@1", [12]));
    must(await s.service.handBack(P1, m.id, "needs another change"));
    expect(await linked()).toEqual([idOf("change", "c1")]);
    must(await route("ref:change/c2@1"));
    expect(await linked()).toEqual([idOf("change", "c2")]);
  });
});
