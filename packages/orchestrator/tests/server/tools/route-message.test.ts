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

/** `msg-1` with an open question `msg-2`, then the user's `msg-3`; `c1` is started, `c3` closed. */
async function answered() {
  const s = await setup();
  s.changes.add({ id: "c1", projectId: P1, stage: "started", mainSession: "s1" });
  s.changes.add({ id: "c3", projectId: P1, stage: "closed" });
  await s.user("limit the logins", "k1");
  const asked = await s.service.askClarification(P1, {
    messageId: "msg-1",
    question: "Where should this go?",
    choices: [{ decision: "attach", changeId: idOf("change", "c1") }, { decision: "reply" }],
  });
  if (!asked.ok) throw new Error(asked.error.code);
  await s.user("the first one", "k3");
  return s;
}

const typed = (decision: string, extra: object = {}) =>
  route(decision, ["the first one"], { answeredBy: "msg-3", ...extra });
const C1_TARGET = { target: "ref:change/c1@1" };

async function redirectsOf(s: ToolKit, id = "msg-1") {
  const found = await s.routing.get(P1, id);
  if (!found.ok) throw new Error(found.error.code);
  return found.value.redirects.map((r) => r.decision);
}
const settledOf = async (s: ToolKit) => (await s.chat.get(P1, "msg-2"))?.question?.settled;
const sessionTexts = async (s: ToolKit) =>
  (await s.queue.list({ sessionId: idOf("session", "s1") })).map((i) => i.text);
const submitted = (s: ToolKit) =>
  s.conversation.submissions.filter((x) => x.messageId === "msg-1").length;

describe("route_message on a message with an open question", () => {
  test("Typed answer routes the original message", async () => {
    const s = await answered();
    const r = await s.call("route_message", typed("attach", C1_TARGET));
    expect(r.outcome).toBe("ok");
    const own = await s.call("route_message", {
      ...route("reply", ["first"]),
      messageId: "msg-3",
    });
    expect(own.outcome).toBe("ok");
    expect(await sessionTexts(s)).toEqual(["limit the logins"]);
    const record = await s.routing.get(P1, "msg-1");
    expect(record.ok && record.value.routing.decision).toBe("reply");
    expect(await redirectsOf(s)).toEqual(["attach"]);
    expect(await redirectsOf(s, "msg-3")).toEqual([]);
    expect(await settledOf(s)).toMatchObject({ by: "orchestrator", done: true });
  });

  test("Orchestrator cannot answer its own question", async () => {
    const s = await answered();
    const bare = await s.call("route_message", route("attach", ["limit"], C1_TARGET));
    expect(failedCode(bare)).toBe("already-routed");
    const early = await s.call(
      "route_message",
      route("attach", ["limit"], { ...C1_TARGET, answeredBy: "msg-1" }),
    );
    expect(failedCode(early)).toBe("invalid-routing");
    expect(await redirectsOf(s)).toEqual([]);
    expect(await settledOf(s)).toBeUndefined();
  });

  test.each(["reply", "command", "attach", "shape"])(
    "%s without answeredBy is refused while the question is open",
    async (decision) => {
      const s = await answered();
      const extra = { ...C1_TARGET, ...(decision === "shape" ? { target: undefined } : {}) };
      const r = await s.call("route_message", route(decision, ["limit"], extra));
      expect(failedCode(r)).toBe("already-routed");
      expect(await redirectsOf(s)).toEqual([]);
      expect(await settledOf(s)).toBeUndefined();
    },
  );

  test.each(["msg-2", "msg-9"])("answeredBy %s is no user message", async (answeredBy) => {
    const s = await answered();
    const r = await s.call("route_message", route("reply", ["Where"], { answeredBy }));
    expect(failedCode(r)).toBe("invalid-routing");
    expect(await redirectsOf(s)).toEqual([]);
  });

  test("Evidence of a typed answer must quote the answer", async () => {
    const s = await answered();
    const r = await s.call(
      "route_message",
      route("reply", ["limit the logins"], { answeredBy: "msg-3" }),
    );
    expect(failedCode(r)).toBe("invalid-routing");
    expect(await redirectsOf(s)).toEqual([]);
  });

  test("command with answeredBy is refused", async () => {
    const s = await answered();
    expect(failedCode(await s.call("route_message", typed("command")))).toBe("invalid-routing");
    expect(await redirectsOf(s)).toEqual([]);
  });

  test("A typed reply stores a redirect and submits nothing", async () => {
    const s = await answered();
    const before = submitted(s);
    expect((await s.call("route_message", typed("reply"))).outcome).toBe("ok");
    expect(await redirectsOf(s)).toEqual(["reply"]);
    expect(submitted(s)).toBe(before);
    expect(await settledOf(s)).toMatchObject({ by: "orchestrator", done: true });
  });

  test("A typed answer can open a tagged Shaping", async () => {
    const s = await answered();
    const r = await s.call("route_message", typed("shape", { title: "Limits", tags: ["backend"] }));
    expect(r.outcome).toBe("ok");
    expect(s.shapings.all().map((x) => x.title)).toEqual(["Limits"]);
    const [shaping] = s.shapings.all();
    expect(shaping && s.shapings.sourcesOf(shaping.id)[0]).toMatchObject({ tags: ["backend"] });
    expect(await redirectsOf(s)).toEqual(["shape"]);
  });

  test.each([
    ["the typed answer names no issue", undefined, []],
    ["asking stored no named issue", [], undefined],
  ])("A typed shape sets the issue aside when %s", async (_name, asked, typedIssues) => {
    const s = await setup();
    s.forge.setIssue(12, { title: "Per-IP cap", body: "Limit requests per IP" });
    await s.user(
      `limit the logins ${formatChip("#12", { kind: "issue", id: "12", version: 1 })}`,
      "k1",
    );
    const question = await s.service.askClarification(P1, {
      messageId: "msg-1",
      question: "Where should this go?",
      choices: [{ decision: "shape", title: "Limits" }, { decision: "reply" }],
      ...(asked === undefined ? {} : { issues: asked }),
    });
    if (!question.ok) throw new Error(question.error.code);
    await s.user("the first one", "k3");
    const issues = typedIssues === undefined ? {} : { issues: typedIssues };
    const r = await s.call("route_message", typed("shape", { title: "Limits", ...issues }));
    expect(r.outcome).toBe("ok");
    const [shaping] = s.shapings.all();
    const kinds = shaping && s.shapings.sourcesOf(shaping.id).map((x) => x.kind);
    expect(kinds).toEqual(["message", "reference"]);
  });

  test("A replayed typed answer returns the stored record", async () => {
    const s = await answered();
    const first = await s.call("route_message", typed("attach", C1_TARGET));
    const again = await s.call("route_message", typed("attach", C1_TARGET), P1, "t2");
    expect(again).toEqual(first);
    expect(await redirectsOf(s)).toEqual(["attach"]);
    expect(await sessionTexts(s)).toHaveLength(1);
  });

  test("A refused typed answer keeps the question open", async () => {
    const s = await answered();
    const closed = await s.call("route_message", typed("attach", { target: "ref:change/c3@1" }));
    expect(failedCode(closed)).toBe("change-closed");
    expect(failedCode(await s.call("route_message", typed("attach")))).toBe("change-not-found");
    expect(await settledOf(s)).toBeUndefined();
    expect((await s.call("route_message", typed("reply"))).outcome).toBe("ok");
  });

  test("answeredBy without a question is refused", async () => {
    const s = await setup();
    await s.user("limit the logins", "k1");
    await s.user("the first one", "k2");
    const r = await s.call("route_message", typed("reply", { answeredBy: "msg-2" }));
    expect(failedCode(r)).toBe("invalid-routing");
  });

  test("answeredBy on a question that never opened is refused", async () => {
    const s = await answered();
    await s.user("limit the sessions", "k4");
    await s.chat.insertQuestion(
      {
        projectId: P1,
        author: "orchestrator",
        text: "Where?",
        references: [],
        widgets: [],
        key: "q",
        at: new Date(1000),
      },
      { messageId: "msg-4", attempt: 2, choices: [{ decision: "reply" }] },
    );
    await s.user("the first one", "k6");
    const r = await s.call("route_message", {
      ...route("reply", ["the first one"], { answeredBy: "msg-6" }),
      messageId: "msg-4",
    });
    expect(failedCode(r)).toBe("invalid-routing");
    expect((await s.routing.get(P1, "msg-4")).ok).toBe(false);
  });
});
