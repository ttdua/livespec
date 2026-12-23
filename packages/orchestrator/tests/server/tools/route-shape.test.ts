import { afterEach, describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { formatChip } from "@livespec/references";
import { P1, P2 } from "../../testing/testbed.ts";
import { setupTools, type ToolKit } from "../../testing/tool-kit.ts";

let current: ToolKit | undefined;
const setup = async () => (current = await setupTools());
afterEach(() => current?.dispose());

const shape = (messageId: string, extra: object) => ({
  messageId,
  decision: "shape",
  reason: "clear intent",
  evidence: ["rate limits"],
  ...extra,
});
const code = (r: { outcome: string; code?: string }) =>
  r.outcome === "failed" ? r.code : r.outcome;
const issue = (n: number) => formatChip(`#${n}`, { kind: "issue", id: String(n), version: 1 });

/** An open Shaping whose only source is the earlier message `msg-0`. */
async function openShaping(s: ToolKit, key = "other") {
  const opened = await s.shapings.open({
    projectId: P1,
    title: "T",
    sources: [{ kind: "message", messageId: "msg-0", version: "1" }],
    key,
  });
  if (!opened.ok) throw new Error(opened.error.code);
  return opened.value.id;
}
const issueSourcesOf = (s: ToolKit, id: ReturnType<typeof idOf<"shaping">>) =>
  s.shapings.sourcesOf(id).filter((x) => x.kind === "issue");

describe("route_message shape", () => {
  test("New Shaping from a message", async () => {
    const s = await setup();
    for (const [i, text] of ["a", "b", "c", "d"].entries()) await s.user(text, `k${i}`);
    await s.user("we need rate limits", "k9");
    const r = await s.call("route_message", shape("msg-5", { title: "Rate limits for the API" }));
    expect(r.outcome).toBe("ok");
    const [shaping, ...rest] = s.shapings.all();
    expect(rest).toEqual([]);
    expect(shaping?.title).toBe("Rate limits for the API");
    expect(s.shapings.sourcesOf(idOf("shaping", shaping?.id ?? ""))).toEqual([
      { kind: "message", messageId: "msg-5", version: "1", content: "we need rate limits" },
    ]);
    const stored = await s.routing.get(P1, "msg-5");
    expect(stored.ok && stored.value.current.decision).toBe("shape");
  });

  test("A replay aimed at another Shaping is refused", async () => {
    const s = await setup();
    const open = async (key: string) => {
      const opened = await s.shapings.open({
        projectId: P1,
        title: key,
        sources: [{ kind: "message", messageId: "msg-0", version: "1" }],
        key,
      });
      return opened.ok ? opened.value.id : idOf("shaping", "none");
    };
    const first = await open("one");
    const other = await open("two");
    await s.user("we need rate limits", "k1");
    const args = (id: string) => shape("msg-1", { target: `ref:shaping/${id}@1` });
    expect((await s.call("route_message", args(first))).outcome).toBe("ok");
    expect((await s.call("route_message", args(first))).outcome).toBe("ok");
    expect(code(await s.call("route_message", args(other)))).toBe("already-routed");
    expect(s.shapings.sourcesOf(other)).toMatchObject([{ messageId: "msg-0" }]);
  });

  test("A replay aimed at a Shaping of another project is refused", async () => {
    const s = await setup();
    const open = async (projectId: typeof P1, key: string) => {
      const opened = await s.shapings.open({
        projectId,
        title: key,
        sources: [{ kind: "message", messageId: "msg-1", version: "1" }],
        key,
      });
      return opened.ok ? opened.value.id : idOf("shaping", "none");
    };
    const mine = await open(P1, "one");
    const foreign = await open(P2, "two");
    await s.user("we need rate limits", "k1");
    const args = (id: string) => shape("msg-1", { target: `ref:shaping/${id}@1` });
    expect((await s.call("route_message", args(mine))).outcome).toBe("ok");
    expect(code(await s.call("route_message", args(foreign)))).toBe("already-routed");
  });

  test("Add to an open Shaping", async () => {
    const s = await setup();
    const opened = await s.shapings.open({
      projectId: P1,
      title: "T",
      sources: [{ kind: "message", messageId: "msg-0", version: "1" }],
      key: "other",
    });
    const id = opened.ok ? opened.value.id : idOf("shaping", "none");
    await s.user("we need rate limits", "k1");
    const r = await s.call("route_message", shape("msg-1", { target: `ref:shaping/${id}@1` }));
    expect(r.outcome).toBe("ok");
    expect(s.shapings.sourcesOf(id)).toMatchObject([
      { messageId: "msg-0" },
      { messageId: "msg-1" },
    ]);
    expect(s.shapings.all()).toHaveLength(1);
  });

  test("A replayed shape adds no duplicate Shaping or source", async () => {
    const s = await setup();
    await s.user("we need rate limits", "k1");
    await s.call("route_message", shape("msg-1", { title: "T" }));
    await s.call("route_message", shape("msg-1", { title: "T" }));
    expect(s.shapings.all()).toHaveLength(1);
    expect(s.shapings.sourcesOf(s.shapings.all()[0]?.id ?? idOf("shaping", "x"))).toHaveLength(1);
  });

  test("a Shaping opened under the key without the message gets its sources", async () => {
    const s = await setup();
    await s.user("we need rate limits", "k1");
    const id = await openShaping(s, `route:${P1}:msg-1`);
    const r = await s.call("route_message", shape("msg-1", { title: "T" }));
    expect(r.outcome).toBe("ok");
    expect(s.shapings.sourcesOf(id)).toMatchObject([
      { messageId: "msg-0" },
      { messageId: "msg-1" },
    ]);
  });

  test("Unknown, closed or non-Shaping target is refused", async () => {
    const s = await setup();
    const opened = await s.shapings.open({
      projectId: P1,
      title: "T",
      sources: [{ kind: "message", messageId: "msg-0", version: "1" }],
      key: "other",
    });
    const id = opened.ok ? opened.value.id : idOf("shaping", "none");
    s.shapings.close(id);
    await s.user("we need rate limits", "k1");
    for (const target of ["ref:shaping/sh404@1", `ref:shaping/${id}@1`, "ref:change/c1@1"]) {
      expect(code(await s.call("route_message", shape("msg-1", { target })))).toBe(
        "shaping-not-found",
      );
    }
    expect((await s.routing.get(P1, "msg-1")).ok).toBe(false);
  });

  test("Shape without a target or title is refused", async () => {
    const s = await setup();
    await s.user("we need rate limits", "k1");
    expect(code(await s.call("route_message", shape("msg-1", {})))).toBe("invalid-routing");
    expect(s.shapings.all()).toHaveLength(0);
  });
});

describe("route_message shape with forge items", () => {
  test("Tags reach every source", async () => {
    const s = await setup();
    s.forge.setIssue(12, { title: "Per-IP cap", body: "Limit requests per IP" });
    await s.user(`we need rate limits ${issue(12)}`, "k1");
    const tags = ["backend", "security-review"] as const;
    const r = await s.call("route_message", shape("msg-1", { title: "T", tags }));
    expect(r.outcome).toBe("ok");
    const id = s.shapings.all()[0]?.id ?? idOf("shaping", "none");
    expect(s.shapings.sourcesOf(id)).toMatchObject([
      { kind: "message", tags },
      { kind: "issue", tags },
    ]);
  });

  test("Edited issue is a new version", async () => {
    const s = await setup();
    const id = await openShaping(s);
    const args = (m: string) => shape(m, { target: `ref:shaping/${id}@1` });
    s.forge.setIssue(12, { title: "Per-IP cap", body: "old" });
    await s.user(`rate limits ${issue(12)}`, "k1");
    await s.call("route_message", args("msg-1"));
    s.forge.setIssue(12, { title: "Per-IP cap", body: "new" });
    await s.user(`more rate limits ${issue(12)}`, "k2");
    expect((await s.call("route_message", args("msg-2"))).outcome).toBe("ok");
    const [before, after, ...rest] = issueSourcesOf(s, id);
    expect(rest).toEqual([]);
    expect(after?.content).toBe("new");
    expect(after?.version).not.toBe(before?.version);
  });

  test("Unchanged issue is not added again", async () => {
    const s = await setup();
    const id = await openShaping(s);
    const args = (m: string) => shape(m, { target: `ref:shaping/${id}@1` });
    s.forge.setIssue(12, { title: "Per-IP cap", body: "same" });
    await s.user(`rate limits ${issue(12)}`, "k1");
    await s.call("route_message", args("msg-1"));
    await s.user(`more rate limits ${issue(12)}`, "k2");
    await s.call("route_message", args("msg-2"));
    expect(issueSourcesOf(s, id)).toHaveLength(1);
    expect(s.shapings.sourcesOf(id)).toHaveLength(4);
  });

  test("Unavailable forge creates nothing", async () => {
    const s = await setup();
    s.forge.setIssue(12, { title: "a", body: "b" });
    s.forge.setIssue(15, { error: "unavailable" });
    await s.user(`rate limits ${issue(12)} ${issue(15)}`, "k1");
    const r = await s.call("route_message", shape("msg-1", { title: "T" }));
    expect(code(r)).toBe("unavailable");
    expect(s.shapings.all()).toEqual([]);
    expect((await s.routing.get(P1, "msg-1")).ok).toBe(false);
  });

  test("Closed target is refused before the forge is read", async () => {
    const s = await setup();
    const id = await openShaping(s);
    s.shapings.close(id);
    s.forge.refuse("unavailable");
    await s.user(`rate limits ${issue(12)}`, "k1");
    const r = await s.call("route_message", shape("msg-1", { target: `ref:shaping/${id}@1` }));
    expect(code(r)).toBe("shaping-not-found");
    expect(s.forge.resolutions).toBe(0);
  });

  test("a missing title is refused before the forge is read", async () => {
    const s = await setup();
    await s.user(`rate limits ${issue(12)}`, "k1");
    expect(code(await s.call("route_message", shape("msg-1", {})))).toBe("invalid-routing");
    expect(s.forge.resolutions).toBe(0);
  });

  test("a replay of a stored shape does not read the forge", async () => {
    const s = await setup();
    s.forge.setIssue(12, { title: "a", body: "b" });
    await s.user(`rate limits ${issue(12)}`, "k1");
    const first = await s.call("route_message", shape("msg-1", { title: "T" }));
    s.forge.refuse("unavailable");
    expect(await s.call("route_message", shape("msg-1", { title: "T" }))).toEqual(first);
    expect(s.forge.reads).toEqual(["issue/12"]);
  });

  test("a replay with a target before its record was stored does not read the forge", async () => {
    const s = await setup();
    const id = await openShaping(s);
    await s.user(`rate limits ${issue(12)}`, "k1");
    // The sources were stored, the process stopped before the routing was recorded.
    await s.shapings.addSources(id, [{ kind: "message", messageId: "msg-1", version: "1" }]);
    s.forge.refuse("unavailable");
    const r = await s.call("route_message", shape("msg-1", { target: `ref:shaping/${id}@1` }));
    expect(r.outcome).toBe("ok");
    expect(s.forge.resolutions).toBe(0);
    const stored = await s.routing.get(P1, "msg-1");
    expect(stored.ok && stored.value.current.decision).toBe("shape");
  });

  test("a message routed again is read for, though the Shaping holds it", async () => {
    const s = await setup();
    const id = await openShaping(s);
    const args = shape("msg-1", { target: `ref:shaping/${id}@1` });
    s.forge.setIssue(12, { title: "a", body: "old" });
    await s.user(`rate limits ${issue(12)}`, "k1");
    await s.call("route_message", args);
    await s.service.redirectMessage(P1, "msg-1", { decision: "reply" });
    s.forge.setIssue(12, { title: "a", body: "new" });
    expect(
      (await s.service.redirectMessage(P1, "msg-1", { decision: "shape", shapingId: id })).ok,
    ).toBe(true);
    expect(issueSourcesOf(s, id).map((x) => x.content)).toEqual(["old", "new"]);
  });
});
