import { afterEach, describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { formatChip } from "@livespec/references";
import { P1 } from "../../testing/testbed.ts";
import { setupTools, type ToolKit } from "../../testing/tool-kit.ts";

let current: ToolKit | undefined;
const setup = async () => (current = await setupTools());
afterEach(() => current?.dispose());

const attach = (target: string, messageId = "msg-1") => ({
  messageId,
  decision: "attach",
  reason: "explicit reference",
  evidence: ["cap"],
  target,
});
const code = (r: { outcome: string; code?: string }) =>
  r.outcome === "failed" ? r.code : r.outcome;

describe("route_message attach", () => {
  test("Attach records the Input", async () => {
    const s = await setup();
    s.changes.add({ id: "c1", projectId: P1, stage: "started", mainSession: "s1" });
    await s.user("please cap it", "k1");
    const r = await s.call("route_message", attach("ref:change/c1@1"));
    expect(r.outcome).toBe("ok");
    const inputs = await s.queue.list({ sessionId: idOf("session", "s1") });
    expect(inputs).toHaveLength(1);
    expect(inputs[0]).toMatchObject({
      class: "instruction",
      text: "please cap it",
      idempotencyKey: "chat:p1:msg-1:1:c1",
    });
    const stored = await s.routing.get(P1, "msg-1");
    expect(stored.ok && stored.value.current).toMatchObject({
      decision: "attach",
      changeId: "c1",
      inputId: inputs[0]?.id,
    });
  });

  test("Attach to a change not started appends once and records once", async () => {
    const s = await setup();
    const c2 = s.changes.add({ id: "c2", projectId: P1, stage: "not-started" });
    await s.user("please cap it", "k1");
    await s.call("route_message", attach("ref:change/c2@1"));
    await s.call("route_message", attach("ref:change/c2@1"));
    expect(s.changes.notesOf(c2)).toEqual(["please cap it"]);
    const stored = await s.routing.get(P1, "msg-1");
    expect(stored.ok && stored.value.current.decision).toBe("attach");
  });

  test("Replay after the Input but before the routing", async () => {
    const s = await setup();
    s.changes.add({ id: "c1", projectId: P1, stage: "started", mainSession: "s1" });
    const m = await s.user("please cap it", "k1");
    await s.queue.enqueue({
      projectId: P1,
      sessionId: idOf("session", "s1"),
      class: "instruction",
      text: m.text,
      idempotencyKey: "chat:p1:msg-1:1:c1",
    });
    await s.call("route_message", attach("ref:change/c1@1"));
    expect(await s.queue.list({ sessionId: idOf("session", "s1") })).toHaveLength(1);
    const stored = await s.routing.get(P1, "msg-1");
    expect(stored.ok && stored.value.current.inputId).toBeDefined();
  });

  test("Closed change is refused", async () => {
    const s = await setup();
    s.changes.add({ id: "c3", projectId: P1, stage: "closed" });
    await s.user("please cap it", "k1");
    expect(code(await s.call("route_message", attach("ref:change/c3@1")))).toBe("change-closed");
    expect((await s.routing.get(P1, "msg-1")).ok).toBe(false);
    expect(await s.queue.list({ projectId: P1 })).toHaveLength(0);
  });

  test("Unknown change, foreign change and non-change target", async () => {
    const s = await setup();
    s.changes.add({
      id: "c9",
      projectId: idOf("project", "p2"),
      stage: "started",
      mainSession: "s9",
    });
    await s.user("please cap it", "k1");
    for (const target of ["ref:change/c404@1", "ref:change/c9@1", "chg:c1", "ref:shaping/sh1@1"]) {
      expect(code(await s.call("route_message", attach(target)))).toBe("change-not-found");
    }
    expect(code(await s.call("route_message", { ...attach("x"), target: undefined }))).toBe(
      "change-not-found",
    );
  });

  test("Handed-back message is attached to another change", async () => {
    const s = await setup();
    s.changes.add({ id: "c1", projectId: P1, stage: "started", mainSession: "s1" });
    s.changes.add({ id: "c2", projectId: P1, stage: "started", mainSession: "s2" });
    for (const [i, text] of ["a", "b", "c"].entries()) await s.user(text, `k${i}`);
    await s.user("please cap it", "k9");
    const args = (target: string) => attach(target, "msg-4");
    await s.call("route_message", args("ref:change/c1@1"));
    await s.service.handBack(P1, "msg-4", "needs another change");
    expect((await s.call("route_message", args("ref:change/c2@1"))).outcome).toBe("ok");
    const inputs = await s.queue.list({ sessionId: idOf("session", "s2") });
    expect(inputs).toHaveLength(1);
    expect(inputs[0]).toMatchObject({
      text: "please cap it",
      idempotencyKey: "chat:p1:msg-4:2:c2",
    });
    const stored = await s.routing.get(P1, "msg-4");
    expect(stored.ok && stored.value.current).toMatchObject({ decision: "attach", changeId: "c2" });
  });

  test("Handed-back message attached to a change not started redirects in one transaction", async () => {
    const s = await setup();
    s.changes.add({ id: "c1", projectId: P1, stage: "started", mainSession: "s1" });
    const c2 = s.changes.add({ id: "c2", projectId: P1, stage: "not-started" });
    await s.user("please cap it", "k1");
    await s.call("route_message", attach("ref:change/c1@1"));
    await s.service.handBack(P1, "msg-1", "no");
    await s.call("route_message", attach("ref:change/c2@1"));
    expect(s.changes.notesOf(c2)).toEqual(["please cap it"]);
    const stored = await s.routing.get(P1, "msg-1");
    expect(stored.ok && stored.value.redirects).toHaveLength(1);
  });
});

describe("route_message attach with named issues", () => {
  const text = `please cap it ${formatChip("#12", { kind: "issue", id: "12", version: 1 })}`;
  const linked = async (s: ToolKit) => [...(await s.routing.changeIssues(P1))];
  const named = (target: string) => ({ ...attach(target), issues: [12] });

  test("Attach to a change not started links its issues", async () => {
    const s = await setup();
    const c2 = s.changes.add({ id: "c2", projectId: P1, stage: "not-started" });
    await s.user(text, "k1");
    expect((await s.call("route_message", named("ref:change/c2@1"))).outcome).toBe("ok");
    expect(s.changes.notesOf(c2)).toEqual([text]);
    expect(await linked(s)).toEqual([[c2, [12]]]);
  });

  test("a replay after the Input but before the routing links the named issues once", async () => {
    const s = await setup();
    s.changes.add({ id: "c1", projectId: P1, stage: "started", mainSession: "s1" });
    const m = await s.user(text, "k1");
    await s.queue.enqueue({
      projectId: P1,
      sessionId: idOf("session", "s1"),
      class: "instruction",
      text: m.text,
      idempotencyKey: "chat:p1:msg-1:1:c1",
    });
    expect((await s.call("route_message", named("ref:change/c1@1"))).outcome).toBe("ok");
    const inputs = await s.queue.list({ sessionId: idOf("session", "s1") });
    expect(inputs).toHaveLength(1);
    const records = await s.db.selectFrom("routing_records").select("message_id").execute();
    expect(records).toEqual([{ message_id: "msg-1" }]);
    const stored = await s.routing.get(P1, "msg-1");
    expect(stored.ok && stored.value.current).toMatchObject({
      inputId: inputs[0]?.id,
      issues: [12],
    });
    expect(await linked(s)).toEqual([[idOf("change", "c1"), [12]]]);
  });

  test("Refused attach links nothing", async () => {
    const s = await setup();
    s.changes.add({ id: "c3", projectId: P1, stage: "closed" });
    await s.user(text, "k1");
    expect(code(await s.call("route_message", named("ref:change/c3@1")))).toBe("change-closed");
    expect(await linked(s)).toEqual([]);
    expect((await s.routing.get(P1, "msg-1")).ok).toBe(false);
  });

  test("the forwarded text is unchanged", async () => {
    const s = await setup();
    s.changes.add({ id: "c1", projectId: P1, stage: "started", mainSession: "s1" });
    s.forge.setIssue(12, { title: "Per-IP cap", body: "Limit requests per IP" });
    await s.user(text, "k1");
    await s.call("route_message", named("ref:change/c1@1"));
    const inputs = await s.queue.list({ sessionId: idOf("session", "s1") });
    expect(inputs.map((i) => i.text)).toEqual([text]);
    expect(s.forge.reads).toEqual([]);
  });
});
