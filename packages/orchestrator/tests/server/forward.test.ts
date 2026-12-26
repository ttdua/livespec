import { afterEach, describe, expect, test } from "bun:test";
import { domainError, err, idOf } from "@livespec/contracts";
import { P1, P2, setupOrchestrator, type OrchestratorTestbed } from "../testing/testbed.ts";
import { forward } from "../../src/server/forward.ts";

let current: OrchestratorTestbed | undefined;
const setup = async () => (current = await setupOrchestrator());
afterEach(() => current?.dispose());

const must = <T>(r: { ok: true; value: T } | { ok: false; error: { code: string } }): T => {
  if (!r.ok) throw new Error(`unexpected ${r.error.code}`);
  return r.value;
};
const code = (r: { ok: boolean; error?: { code: string } }) => (r.ok ? "ok" : r.error?.code);
const ATTACH = { reason: "explicit reference", evidence: ["quote"], mode: "record" } as const;

async function post(s: OrchestratorTestbed, projectId: typeof P1, text: string, key = "k") {
  return must(await s.service.postUserMessage({ projectId, text, key }));
}

describe("forwarding to a started change", () => {
  test("Same message id in two projects", async () => {
    const s = await setup();
    const c1 = s.changes.add({ id: "c1", projectId: P1, stage: "started", mainSession: "s1" });
    const c2 = s.changes.add({ id: "c2", projectId: P2, stage: "started", mainSession: "s2" });
    const m1 = await post(s, P1, "text one");
    const m2 = await post(s, P2, "text two");
    expect(m1.id).toBe(m2.id);
    must(await forward(s.deps, m1, c1, ATTACH));
    must(await forward(s.deps, m2, c2, ATTACH));
    const a = await s.queue.list({ sessionId: idOf("session", "s1") });
    const b = await s.queue.list({ sessionId: idOf("session", "s2") });
    expect(a.map((i) => i.text)).toEqual(["text one"]);
    expect(b.map((i) => i.text)).toEqual(["text two"]);
  });

  test("Forwarded text is unchanged", async () => {
    const s = await setup();
    const c1 = s.changes.add({ id: "c1", projectId: P1, stage: "started", mainSession: "s1" });
    await post(s, P1, "first", "k0");
    await post(s, P1, "second", "k1");
    await post(s, P1, "third", "k2");
    const text = "@[per-ip-cap](ref:change/c1@5) also cap /login at 10/min";
    const m = await post(s, P1, text, "k3");
    expect(m.id).toBe("msg-4");
    const r = must(await forward(s.deps, m, c1, ATTACH));
    const inputs = await s.queue.list({ sessionId: idOf("session", "s1") });
    expect(inputs).toHaveLength(1);
    expect(inputs[0]).toMatchObject({
      class: "instruction",
      text,
      idempotencyKey: "chat:p1:msg-4:1:c1",
    });
    expect(r.inputId).toBe(inputs[0]?.id);
    expect(r.record).toBeUndefined();
  });

  test("A repeated forward enqueues one Input", async () => {
    const s = await setup();
    const c1 = s.changes.add({ id: "c1", projectId: P1, stage: "started", mainSession: "s1" });
    const m = await post(s, P1, "hello");
    const a = must(await forward(s.deps, m, c1, ATTACH));
    const b = must(await forward(s.deps, m, c1, ATTACH));
    expect(b.inputId).toBe(a.inputId);
    expect(await s.queue.list({ sessionId: idOf("session", "s1") })).toHaveLength(1);
  });

  test("A replay after the change got a new main session enqueues no second Input", async () => {
    const s = await setup();
    const c1 = s.changes.add({ id: "c1", projectId: P1, stage: "started", mainSession: "s1" });
    const m = await post(s, P1, "hello");
    const first = must(await forward(s.deps, m, c1, ATTACH));
    s.changes.add({ id: "c1", projectId: P1, stage: "started", mainSession: "s1-next" });
    const replay = must(await forward(s.deps, m, c1, ATTACH));
    expect(replay.inputId).toBe(first.inputId);
    expect(await s.queue.list({ projectId: P1 })).toHaveLength(1);
  });

  test("ensureMainSession refusal is returned with its code", async () => {
    const s = await setup();
    const c1 = s.changes.add({ id: "c1", projectId: P1, stage: "started" });
    s.changes.refuseEnsure("session-unavailable");
    const m = await post(s, P1, "hello");
    expect(code(await forward(s.deps, m, c1, ATTACH))).toBe("session-unavailable");
    expect(await s.queue.list({ projectId: P1 })).toHaveLength(0);
  });

  test("Closed, unknown and foreign changes are refused", async () => {
    const s = await setup();
    const closed = s.changes.add({ id: "c3", projectId: P1, stage: "closed" });
    const foreign = s.changes.add({ id: "c9", projectId: P2, stage: "started", mainSession: "s9" });
    const m = await post(s, P1, "hello");
    expect(code(await forward(s.deps, m, closed, ATTACH))).toBe("change-closed");
    expect(code(await forward(s.deps, m, foreign, ATTACH))).toBe("change-not-found");
    expect(code(await forward(s.deps, m, idOf("change", "nope"), ATTACH))).toBe("change-not-found");
  });
});

describe("forwarding to a change not started", () => {
  test("Note and routing record are stored together", async () => {
    const s = await setup();
    const c2 = s.changes.add({ id: "c2", projectId: P1, stage: "not-started" });
    const m = await post(s, P1, "cover the CLI too");
    const r = must(await forward(s.deps, m, c2, ATTACH));
    expect(r.inputId).toBeUndefined();
    expect(r.record?.routing).toEqual({ decision: "attach", changeId: c2 });
    expect(s.changes.notesOf(c2)).toEqual(["cover the CLI too"]);
    expect(await s.queue.list({ projectId: P1 })).toHaveLength(0);
  });

  test("Replay of a context append", async () => {
    const s = await setup();
    const c2 = s.changes.add({ id: "c2", projectId: P1, stage: "not-started" });
    const m = await post(s, P1, "cover the CLI too");
    must(await forward(s.deps, m, c2, ATTACH));
    expect(code(await forward(s.deps, m, c2, ATTACH))).toBe("already-routed");
    expect(s.changes.notesOf(c2)).toEqual(["cover the CLI too"]);
    expect(must(await s.routing.get(P1, m.id)).redirects).toEqual([]);
  });

  test("A refused routing leaves no note", async () => {
    const s = await setup();
    const c2 = s.changes.add({ id: "c2", projectId: P1, stage: "not-started" });
    const m = await post(s, P1, "cover the CLI too");
    const r = await forward(s.deps, m, c2, { ...ATTACH, evidence: [] });
    expect(code(r)).toBe("invalid-routing");
    expect(s.changes.notesOf(c2)).toEqual([]);
  });
});

describe("forwarding a handed-back message", () => {
  test("A redirect uses the next attempt for the Input key", async () => {
    const s = await setup();
    const c1 = s.changes.add({ id: "c1", projectId: P1, stage: "started", mainSession: "s1" });
    const c2 = s.changes.add({ id: "c2", projectId: P1, stage: "started", mainSession: "s2" });
    const m = await post(s, P1, "hello");
    const first = must(await forward(s.deps, m, c1, ATTACH));
    must(
      await s.routing.record({
        projectId: P1,
        messageId: m.id,
        routing: { decision: "attach", changeId: c1, inputId: first.inputId },
        reason: "r",
        evidence: ["hello"],
      }),
    );
    const second = must(
      await forward(s.deps, m, c2, { ...ATTACH, mode: "redirect", keepLinks: false }),
    );
    const inputs = await s.queue.list({ sessionId: idOf("session", "s2") });
    expect(inputs.map((i) => i.idempotencyKey)).toEqual(["chat:p1:msg-1:2:c2"]);
    expect(second.inputId).toBe(inputs[0]?.id);
  });

  test("A redirect to a change not started stores the redirect with the note", async () => {
    const s = await setup();
    const c1 = s.changes.add({ id: "c1", projectId: P1, stage: "not-started" });
    const c2 = s.changes.add({ id: "c2", projectId: P1, stage: "not-started" });
    const m = await post(s, P1, "hello");
    must(await forward(s.deps, m, c1, ATTACH));
    const r = must(await forward(s.deps, m, c2, { ...ATTACH, mode: "redirect", keepLinks: false }));
    expect(r.record?.current).toEqual({ decision: "attach", changeId: c2 });
    expect(s.changes.notesOf(c2)).toEqual(["hello"]);
  });
});

describe("forwarding when the routing log fails", () => {
  test("Routing store fails while forwarding", async () => {
    const s = await setup();
    const c1 = s.changes.add({ id: "c1", projectId: P1, stage: "started", mainSession: "s1" });
    for (let i = 1; i <= 5; i += 1) await post(s, P1, `filler ${i}`, `f${i}`);
    const m = await post(s, P1, "the sixth", "k6");
    const down = {
      ...s.deps,
      routing: { ...s.deps.routing, get: async () => err(domainError("store-failed", "down")) },
    };
    expect(code(await forward(down, m, c1, ATTACH))).toBe("store-failed");
    expect(await s.queue.list({ sessionId: idOf("session", "s1") })).toEqual([]);
    expect(code(await s.routing.get(P1, m.id))).toBe("routing-not-found");
  });
});
