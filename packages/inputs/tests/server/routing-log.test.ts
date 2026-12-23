import { afterEach, describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { setupInputs } from "../testing.ts";
import { createRoutingLog } from "../../src/server/routing-log.ts";

let current: Awaited<ReturnType<typeof setupInputs>> | undefined;
const setup = async () => (current = await setupInputs());
afterEach(() => current?.dispose());

const must = <T>(r: { ok: true; value: T } | { ok: false; error: { code: string } }): T => {
  if (!r.ok) throw new Error(`unexpected ${r.error.code}`);
  return r.value;
};
const code = (r: { ok: boolean; error?: { code: string } }) => (r.ok ? "ok" : r.error?.code);

const P1 = idOf("project", "p-1");
const C1 = idOf("change", "c-1");
const C2 = idOf("change", "c-2");
const base = (over: Record<string, unknown> = {}) => ({
  projectId: "p-1",
  messageId: "m-1",
  routing: { decision: "attach", changeId: "c-1" },
  reason: "explicit reference",
  evidence: ["@c-1 please also cover the CLI"],
  ...over,
});

describe("routing records", () => {
  test("Attach is recorded", async () => {
    const s = await setup();
    const at = s.clock.now();
    must(
      await s.routing.record(
        base({ routing: { decision: "attach", changeId: "c-1", inputId: "i-1" } }),
      ),
    );
    const rec = must(await s.routing.get(P1, "m-1"));
    expect(rec).toEqual({
      projectId: P1,
      messageId: "m-1",
      routing: { decision: "attach", changeId: C1, inputId: idOf("input", "i-1") },
      reason: "explicit reference",
      evidence: ["@c-1 please also cover the CLI"],
      at,
      redirects: [],
      current: { decision: "attach", changeId: C1, inputId: idOf("input", "i-1") },
    });
  });

  test("Invalid routing is refused", async () => {
    const s = await setup();
    const results = [
      await s.routing.record(base({ routing: { decision: "attach" } })),
      await s.routing.record(base({ reason: "" })),
      await s.routing.record(base({ evidence: [] })),
      await s.routing.record(base({ evidence: [""] })),
    ];
    expect(results.map(code)).toEqual(Array.from({ length: 4 }, () => "invalid-routing"));
    expect(code(await s.routing.get(P1, "m-1"))).toBe("routing-not-found");
    expect(s.tracer.spans.at(-1)).toMatchObject({
      name: "routing.record",
      attributes: { "error.code": "invalid-routing" },
    });
  });

  test("Second record is refused", async () => {
    const s = await setup();
    const first = must(await s.routing.record(base()));
    const second = await s.routing.record(base({ routing: { decision: "reply" }, reason: "x" }));
    expect(code(second)).toBe("already-routed");
    expect(must(await s.routing.get(P1, "m-1"))).toEqual(first);
    expect(s.tracer.spans.at(-1)?.attributes["error.code"]).toBe("already-routed");
  });
});

describe("routing redirects", () => {
  test("Redirects are kept in order", async () => {
    const s = await setup();
    must(await s.routing.record(base({ routing: { decision: "reply" } })));
    s.clock.advance(1000);
    must(await s.routing.redirect(P1, "m-1", { decision: "shape" }));
    s.clock.advance(1000);
    const rec = must(await s.routing.redirect(P1, "m-1", { decision: "attach", changeId: "c-2" }));
    expect(rec.redirects.map((r) => [r.decision, r.changeId])).toEqual([
      ["shape", undefined],
      ["attach", C2],
    ]);
    expect(rec.current).toEqual({ decision: "attach", changeId: C2 });
    expect(must(await s.routing.get(P1, "m-1"))).toEqual(rec);
  });

  test("Redirect without a record is refused", async () => {
    const s = await setup();
    const r = await s.routing.redirect(P1, "m-9", { decision: "shape" });
    expect(code(r)).toBe("routing-not-found");
    expect(s.tracer.spans.at(-1)).toMatchObject({
      name: "routing.redirect",
      attributes: { "error.code": "routing-not-found" },
    });
  });

  test("Redirect to attach needs a change", async () => {
    const s = await setup();
    must(await s.routing.record(base({ routing: { decision: "reply" } })));
    expect(code(await s.routing.redirect(P1, "m-1", { decision: "attach" }))).toBe(
      "invalid-routing",
    );
    expect(must(await s.routing.get(P1, "m-1")).redirects).toEqual([]);
    expect(code(await s.routing.redirect(P1, "m-9", { decision: "attach" }))).toBe(
      "invalid-routing",
    );
  });
});

describe("routing events", () => {
  const routed = (s: Awaited<ReturnType<typeof setupInputs>>) =>
    s.bus.published.filter((e) => e.type === "message.routed");

  test("Record and redirect publish", async () => {
    const s = await setup();
    must(await s.routing.record(base({ routing: { decision: "reply" } })));
    must(await s.routing.redirect(P1, "m-1", { decision: "attach", changeId: "c-2" }));
    const events = routed(s);
    expect(events).toMatchObject([
      { projectId: P1, payload: { messageId: "m-1", decision: "reply" } },
      { projectId: P1, payload: { messageId: "m-1", decision: "attach", changeId: C2 } },
    ]);
    expect("changeId" in (events[0]?.payload ?? {})).toBe(false);
  });

  test("Refused routing publishes nothing", async () => {
    const s = await setup();
    must(await s.routing.record(base()));
    expect(code(await s.routing.record(base()))).toBe("already-routed");
    expect(code(await s.routing.redirect(P1, "m-9", { decision: "shape" }))).toBe(
      "routing-not-found",
    );
    expect(routed(s)).toHaveLength(1);
  });
});

describe("routing record read", () => {
  test("Missing record", async () => {
    const s = await setup();
    expect(code(await s.routing.get(P1, "m-9"))).toBe("routing-not-found");
  });

  test("Store failure is not a missing record", async () => {
    const s = await setup();
    const failing = createRoutingLog({
      ...s.deps,
      repos: (db) => {
        const bound = s.deps.repos(db);
        return {
          ...bound,
          routing: {
            ...bound.routing,
            find: async () => {
              throw new Error("disk");
            },
          },
        };
      },
    });
    expect(code(await failing.get(P1, "m-1"))).toBe("store-failed");
    const errors = s.logger.logs.filter((l) => l.level === "error");
    expect(errors).toHaveLength(1);
    expect(errors[0]?.fields).toMatchObject({
      projectId: "p-1",
      messageId: "m-1",
      errorMessage: "disk",
    });
  });
});
