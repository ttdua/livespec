import { afterEach, describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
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
      { kind: "message", messageId: "msg-5", version: "1" },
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
    expect(s.shapings.sourcesOf(other).map((x) => x.messageId)).toEqual(["msg-0"]);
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
    expect(s.shapings.sourcesOf(id).map((x) => x.messageId)).toEqual(["msg-0", "msg-1"]);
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
