import { afterEach, describe, expect, test } from "bun:test";
import { domainError, err, idOf } from "@livespec/contracts";
import { formatChip } from "@livespec/references";
import { routeMessage } from "../../../src/server/tools/route-message.ts";
import { setupTools, type ToolKit } from "../../testing/tool-kit.ts";
import { P1 } from "../../testing/testbed.ts";

let current: ToolKit | undefined;
const setup = async () => (current = await setupTools());
afterEach(() => current?.dispose());

const route = (decision: string, evidence: readonly string[], extra: object = {}) => ({
  messageId: "msg-1",
  decision,
  reason: "because",
  evidence,
  ...extra,
});
const failedCode = (r: { outcome: string; code?: string }) =>
  r.outcome === "failed" ? r.code : r.outcome;

describe("route_message", () => {
  test("reply records the routing", async () => {
    const s = await setup();
    await s.user("what is the status?", "k1");
    const r = await s.call("route_message", route("reply", ["status"]));
    expect(r).toMatchObject({ outcome: "ok", data: { current: { decision: "reply" } } });
    const stored = await s.routing.get(P1, "msg-1");
    expect(stored.ok && stored.value.reason).toBe("because");
  });

  test("Tool call is audited", async () => {
    const s = await setup();
    await s.user("what is the status?", "k1");
    await s.call("route_message", route("reply", ["status"]));
    expect(s.audit.records).toHaveLength(1);
    expect(s.audit.records[0]).toMatchObject({
      role: "orchestrator",
      projectId: P1,
      tool: "route_message",
      outcome: "ok",
    });
  });

  test("Evidence must quote the message", async () => {
    const s = await setup();
    await s.user("pause per-ip-cap", "k1");
    const r = await s.call("route_message", route("command", ["stop everything"]));
    expect(failedCode(r)).toBe("invalid-routing");
    expect((await s.routing.get(P1, "msg-1")).ok).toBe(false);
  });

  test("Unknown tag is refused", async () => {
    const s = await setup();
    await s.user("add rate limits", "k1");
    for (const tags of [["cooking"], ["backend", "backend"]]) {
      const r = await s.call("route_message", route("shape", ["rate"], { title: "T", tags }));
      expect(r.outcome).toBe("invalid");
    }
    expect((await s.routing.get(P1, "msg-1")).ok).toBe(false);
    expect(s.shapings.all()).toEqual([]);
  });

  test("Orchestrator message cannot be routed", async () => {
    const s = await setup();
    await s.service.postOrchestratorMessage({ projectId: P1, text: "hello", key: "o1" });
    const r = await s.call("route_message", route("reply", ["hello"]));
    expect(failedCode(r)).toBe("message-not-found");
  });

  test("Unknown message is refused", async () => {
    const s = await setup();
    expect(failedCode(await s.call("route_message", route("reply", ["x"])))).toBe(
      "message-not-found",
    );
  });

  test("Different second routing is refused", async () => {
    const s = await setup();
    await s.user("a question", "k1");
    await s.call("route_message", route("reply", ["question"]));
    const r = await s.call("route_message", route("shape", ["question"], { title: "T" }));
    expect(failedCode(r)).toBe("already-routed");
  });

  test("Same routing again answers with the stored record", async () => {
    const s = await setup();
    await s.user("a question", "k1");
    const first = await s.call("route_message", route("reply", ["question"]));
    const again = await s.call("route_message", route("reply", ["question"]));
    expect(again).toEqual(first);
    const stored = await s.routing.get(P1, "msg-1");
    expect(stored.ok && stored.value.redirects).toEqual([]);
  });

  test("Handed-back message is routed elsewhere", async () => {
    const s = await setup();
    s.changes.add({ id: "c1", projectId: P1, stage: "started", mainSession: "s1" });
    await s.user("pad", "k0");
    await s.user("pad", "k00");
    await s.user("pad", "k000");
    const m = await s.user("add rate limits for the api", "k1");
    expect(m.id).toBe("msg-4");
    await s.call("route_message", {
      ...route("attach", ["rate"]),
      messageId: "msg-4",
      target: "ref:change/c1@1",
    });
    expect((await s.service.handBack(P1, "msg-4", "needs a new change")).ok).toBe(true);
    const r = await s.call("route_message", {
      ...route("shape", ["rate limits"]),
      messageId: "msg-4",
      title: "Rate limits",
    });
    expect(r.outcome).toBe("ok");
    const stored = await s.routing.get(P1, "msg-4");
    expect(stored.ok && stored.value.redirects.map((x) => x.decision)).toEqual(["shape"]);
    expect(stored.ok && stored.value.current.decision).toBe("shape");
  });

  test("Replay after a crash", async () => {
    const s = await setup();
    s.changes.add({ id: "c1", projectId: P1, stage: "started", mainSession: "s1" });
    await s.user("do the thing", "k1");
    const args = { ...route("attach", ["thing"]), target: "ref:change/c1@1" };
    const first = await s.call("route_message", args);
    // The tool result was lost: the call runs again.
    const again = await s.call("route_message", args);
    expect(again).toEqual(first);
    expect(await s.queue.list({ sessionId: idOf("session", "s1") })).toHaveLength(1);
    const stored = await s.routing.get(P1, "msg-1");
    expect(stored.ok && stored.value.redirects).toHaveLength(0);
  });

  test("a failing routing log is an error, not an unrouted message", async () => {
    const s = await setup();
    await s.user("a question", "k1");
    const failing = {
      ...s.deps,
      routing: { ...s.deps.routing, get: async () => err(domainError("store-failed", "down")) },
    };
    const r = await routeMessage(failing, P1, {
      messageId: "msg-1",
      decision: "reply",
      reason: "r",
      evidence: ["question"],
    });
    expect(r.ok === false && r.error.code).toBe("store-failed");
    expect((await s.routing.get(P1, "msg-1")).ok).toBe(false);
  });

  test("Replay after the redirect routes nothing twice", async () => {
    const s = await setup();
    s.changes.add({ id: "c1", projectId: P1, stage: "started", mainSession: "s1" });
    s.changes.add({ id: "c2", projectId: P1, stage: "started", mainSession: "s2" });
    await s.user("do the thing", "k1");
    const attach = (target: string) => ({ ...route("attach", ["thing"]), target });
    await s.call("route_message", attach("ref:change/c1@1"));
    await s.service.handBack(P1, "msg-1", "no");
    const first = await s.call("route_message", attach("ref:change/c2@1"));
    const again = await s.call("route_message", attach("ref:change/c2@1"));
    expect(again).toEqual(first);
    const stored = await s.routing.get(P1, "msg-1");
    expect(stored.ok && stored.value.redirects).toHaveLength(1);
  });

  test("Handed-back message routed to the same decision still appends a redirect", async () => {
    const s = await setup();
    s.changes.add({ id: "c1", projectId: P1, stage: "started", mainSession: "s1" });
    await s.user("do the thing", "k1");
    const args = { ...route("attach", ["thing"]), target: "ref:change/c1@1" };
    await s.call("route_message", args);
    await s.service.handBack(P1, "msg-1", "no");
    await s.call("route_message", args);
    const stored = await s.routing.get(P1, "msg-1");
    expect(stored.ok && stored.value.redirects).toHaveLength(1);
  });
});

const issueChip = (n: number) => formatChip(`#${n}`, { kind: "issue", id: String(n), version: 1 });
const pullChip = formatChip("PR 30", { kind: "pull-request", id: "30", version: 1 });

const linksOfP1 = async (s: ToolKit) =>
  Object.fromEntries(await s.routing.changeIssues(P1)) as Record<string, readonly number[]>;

describe("route_message named issues", () => {
  const issuesSetup = async () => {
    const s = await setup();
    s.changes.add({ id: "c1", projectId: P1, stage: "started", mainSession: "s1" });
    s.forge.setIssue(12, { title: "twelve", body: "" });
    s.forge.setIssue(7, { title: "seven", body: "" });
    return s;
  };
  const attachC1 = (extra: object = {}) =>
    route("attach", ["fix"], { target: "ref:change/c1@1", ...extra });

  test("Only named issues are linked", async () => {
    const s = await issuesSetup();
    await s.user(`fix ${issueChip(12)} like ${issueChip(7)}`, "k1");
    expect((await s.call("route_message", attachC1({ issues: [12] }))).outcome).toBe("ok");
    expect(await linksOfP1(s)).toEqual({ c1: [12] });
  });

  test("Issue outside the message is refused", async () => {
    const s = await issuesSetup();
    await s.user(`fix ${issueChip(12)}`, "k1");
    await s.user(`fix ${pullChip}`, "k2");
    for (const [messageId, n] of [
      ["msg-1", 13],
      ["msg-2", 30],
    ] as const) {
      const r = await s.call("route_message", { ...attachC1({ issues: [n] }), messageId });
      expect(failedCode(r)).toBe("invalid-routing");
      expect((await s.routing.get(P1, messageId)).ok).toBe(false);
    }
    expect(await s.queue.list({ projectId: P1 })).toHaveLength(0);
  });

  test("a list that repeats a number or holds no positive integer is invalid", async () => {
    const s = await issuesSetup();
    await s.user(`fix ${issueChip(12)}`, "k1");
    const tooMany = Array.from({ length: 21 }, (_, i) => i + 1);
    for (const issues of [[12, 12], [0], [1.5], tooMany]) {
      expect((await s.call("route_message", attachC1({ issues }))).outcome).toBe("invalid");
    }
    expect((await s.routing.get(P1, "msg-1")).ok).toBe(false);
  });

  test("reply keeps the named issues in its record", async () => {
    const s = await issuesSetup();
    await s.user(`what about ${issueChip(12)}?`, "k1");
    await s.call("route_message", route("reply", ["what"], { issues: [12] }));
    const stored = await s.routing.get(P1, "msg-1");
    expect(stored.ok && stored.value.current).toEqual({ decision: "reply", issues: [12] });
  });

  test("an empty list is kept apart from none", async () => {
    const s = await issuesSetup();
    await s.user(`what about ${issueChip(12)}?`, "k1");
    await s.call("route_message", route("reply", ["what"], { issues: [] }));
    const stored = await s.routing.get(P1, "msg-1");
    expect(stored.ok && stored.value.current).toEqual({ decision: "reply", issues: [] });
    expect((await s.call("route_message", route("reply", ["what"]))).outcome).toBe("ok");
  });

  test("Different issues are refused", async () => {
    const s = await issuesSetup();
    await s.user(`fix ${issueChip(12)}`, "k1");
    await s.call("route_message", attachC1());
    for (const issues of [[12], []]) {
      const r = await s.call("route_message", attachC1({ issues }));
      expect(failedCode(r)).toBe("already-routed");
    }
    expect(await linksOfP1(s)).toEqual({});
  });

  test("the same numbers in another order are the same routing", async () => {
    const s = await issuesSetup();
    await s.user(`fix ${issueChip(12)} and ${issueChip(7)}`, "k1");
    const first = await s.call("route_message", attachC1({ issues: [12, 7] }));
    expect(await s.call("route_message", attachC1({ issues: [7, 12] }))).toEqual(first);
    expect(await s.call("route_message", attachC1())).toEqual(first);
    for (const issues of [[12], []]) {
      const r = await s.call("route_message", attachC1({ issues }));
      expect(failedCode(r)).toBe("already-routed");
    }
  });

  test("a handed-back message routed again keeps or replaces its issues", async () => {
    const s = await issuesSetup();
    await s.user(`fix ${issueChip(12)}`, "k1");
    await s.call("route_message", attachC1({ issues: [12] }));
    await s.service.handBack(P1, "msg-1", "no");
    await s.call("route_message", route("reply", ["fix"]));
    const stored = await s.routing.get(P1, "msg-1");
    expect(stored.ok && stored.value.current).toEqual({ decision: "reply", issues: [12] });
    expect(await linksOfP1(s)).toEqual({});

    await s.service.redirectMessage(P1, "msg-1", {
      decision: "attach",
      changeId: idOf("change", "c1"),
    });
    await s.service.handBack(P1, "msg-1", "no");
    await s.call("route_message", attachC1({ issues: [] }));
    const replaced = await s.routing.get(P1, "msg-1");
    expect(replaced.ok && replaced.value.current).toMatchObject({ changeId: "c1", issues: [] });
    expect(await linksOfP1(s)).toEqual({});
  });
});
