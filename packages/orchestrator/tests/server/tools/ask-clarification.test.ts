import { afterEach, describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { setupTools, type ToolKit } from "../../testing/tool-kit.ts";
import { P1 } from "../../testing/testbed.ts";

let current: ToolKit | undefined;
afterEach(() => current?.dispose());

/** `c1` is started with main session `s1`, `c3` is closed, `msg-1` is unrouted. */
async function setup() {
  const s = await setupTools();
  current = s;
  s.changes.add({ id: "c1", projectId: P1, stage: "started", mainSession: "s1" });
  s.changes.add({ id: "c3", projectId: P1, stage: "closed" });
  await s.user("limit the logins", "k1");
  return s;
}

const C1 = { decision: "attach", target: "ref:change/c1@1" };
const LIMITS = { decision: "shape", title: "Login limits" };
const REPLY = { decision: "reply" };

const ask = (choices: readonly object[], extra: object = {}) => ({
  messageId: "msg-1",
  question: "Where should this go?",
  choices,
  ...extra,
});
const failedCode = (r: { outcome: string; code?: string }) =>
  r.outcome === "failed" ? r.code : r.outcome;
const stored = async (s: ToolKit) => (await s.chat.page(P1, { limit: 10 })).length;

describe("ask_clarification", () => {
  test("Question is asked", async () => {
    const s = await setup();
    const sh = await s.shapings.open({
      projectId: P1,
      title: "Open one",
      sources: [{ kind: "message", messageId: "msg-9", version: "1", content: "x" }],
      key: "seed",
    });
    if (!sh.ok) throw new Error(sh.error.code);
    const shaping = { decision: "shape", target: `ref:shaping/${sh.value.id}@1` };
    const r = await s.call("ask_clarification", ask([C1, LIMITS, shaping, REPLY]));
    const choices = [
      { decision: "attach", changeId: idOf("change", "c1") },
      { decision: "shape", title: "Login limits" },
      { decision: "shape", shapingId: sh.value.id },
      { decision: "reply" },
    ];
    expect(r).toMatchObject({ outcome: "ok", data: { questionId: "msg-2", choices } });
    const question = await s.chat.get(P1, "msg-2");
    expect(question?.text).toBe("Where should this go?");
    expect(question?.question?.choices).toEqual(choices as never);
    const record = await s.routing.get(P1, "msg-1");
    expect(record.ok && record.value.current.decision).toBe("reply");
    expect(await s.queue.list({ sessionId: idOf("session", "s1") })).toEqual([]);
    expect(s.shapings.all()).toHaveLength(1);
  });

  test.each([
    ["attach without a target", { decision: "attach" }, "invalid-routing"],
    ["attach with a title", { ...C1, title: "T" }, "invalid-routing"],
    [
      "shape with a target and a title",
      { ...LIMITS, target: "ref:shaping/sh1@1" },
      "invalid-routing",
    ],
    ["shape with neither", { decision: "shape" }, "invalid-routing"],
    ["reply with a target", { ...REPLY, target: "ref:change/c1@1" }, "invalid-routing"],
    [
      "attach to no change",
      { decision: "attach", target: "ref:shaping/sh1@1" },
      "change-not-found",
    ],
    ["shape on no Shaping", { decision: "shape", target: "ref:change/c1@1" }, "shaping-not-found"],
    [
      "Closed change as a choice",
      { decision: "attach", target: "ref:change/c3@1" },
      "change-closed",
    ],
  ])("%s is refused", async (_name, choice, code) => {
    const s = await setup();
    const r = await s.call("ask_clarification", ask([choice, REPLY]));
    expect(failedCode(r)).toBe(code);
    expect(await stored(s)).toBe(1);
    expect((await s.routing.get(P1, "msg-1")).ok).toBe(false);
  });

  test("Same choice twice", async () => {
    const s = await setup();
    expect(failedCode(await s.call("ask_clarification", ask([C1, C1])))).toBe("invalid-routing");
    expect(await stored(s)).toBe(1);
  });

  test("Fewer than two or more than four choices are invalid", async () => {
    const s = await setup();
    for (const choices of [[C1], [C1, C1, C1, C1, C1]]) {
      expect((await s.call("ask_clarification", ask(choices))).outcome).toBe("invalid");
    }
    expect(await stored(s)).toBe(1);
  });

  test("An issue that is no chip of the message is refused", async () => {
    const s = await setup();
    const r = await s.call("ask_clarification", ask([C1, REPLY], { issues: [12] }));
    expect(failedCode(r)).toBe("invalid-routing");
    expect(await stored(s)).toBe(1);
  });

  test("Routed elsewhere in the same round", async () => {
    const s = await setup();
    const [routed, asked] = await Promise.all([
      s.call("route_message", {
        messageId: "msg-1",
        decision: "attach",
        target: "ref:change/c1@1",
        reason: "because",
        evidence: ["logins"],
      }),
      s.call("ask_clarification", ask([C1, REPLY]), P1, "t2"),
    ]);
    expect(routed.outcome).toBe("ok");
    expect(failedCode(asked)).toBe("already-routed");
    expect(await stored(s)).toBe(1);
    const record = await s.routing.get(P1, "msg-1");
    expect(record.ok && record.value.current.decision).toBe("attach");
  });
});
