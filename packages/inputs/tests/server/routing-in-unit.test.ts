import { afterEach, describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { publishAfterCommit } from "@livespec/contracts/app";
import { transact } from "@livespec/store";
import { setupInputs } from "../testing.ts";
import { redirectInUnit, recordInUnit } from "../../src/server/routing-log.ts";
import type { InputsUnit } from "../../src/server/deps.ts";

let current: Awaited<ReturnType<typeof setupInputs>> | undefined;
const setup = async () => (current = await setupInputs());
afterEach(() => current?.dispose());

const P1 = idOf("project", "p-1");
const raw = (over: Record<string, unknown> = {}) => ({
  projectId: "p-1",
  messageId: "m-1",
  routing: { decision: "reply" },
  reason: "answer",
  evidence: ["question"],
  ...over,
});
const code = (r: { ok: boolean; error?: { code: string } }) => (r.ok ? "ok" : r.error?.code);
const boom = new Error("rolled back");

type Testbed = Awaited<ReturnType<typeof setupInputs>>;
const routed = (s: Testbed) => s.bus.published.filter((e) => e.type === "message.routed");

/** Runs `body` in a committed unit and publishes its events like a caller would. */
async function committed<T>(s: Testbed, body: (unit: InputsUnit) => Promise<T>): Promise<T> {
  const { value, events } = await transact(s.db, s.clock, body);
  await publishAfterCommit(s.bus, events, s.logger);
  return value;
}

describe("recordInUnit", () => {
  test("a unit that throws stores nothing and publishes nothing", async () => {
    const s = await setup();
    const run = committed(s, async (unit) => {
      await recordInUnit(s.deps, unit, raw());
      throw boom;
    });
    await expect(run).rejects.toBe(boom);
    expect(code(await s.routing.get(P1, "m-1"))).toBe("routing-not-found");
    expect(routed(s)).toEqual([]);
  });

  test("a committed unit stores the record and publishes one message.routed", async () => {
    const s = await setup();
    const result = await committed(s, (unit) => recordInUnit(s.deps, unit, raw()));
    expect(code(result)).toBe("ok");
    expect(code(await s.routing.get(P1, "m-1"))).toBe("ok");
    expect(routed(s)).toMatchObject([
      { projectId: P1, payload: { messageId: "m-1", decision: "reply" } },
    ]);
  });

  test("invalid and repeated records are refused like record", async () => {
    const s = await setup();
    expect(code(await committed(s, (u) => recordInUnit(s.deps, u, raw({ reason: "" }))))).toBe(
      "invalid-routing",
    );
    await committed(s, (u) => recordInUnit(s.deps, u, raw()));
    expect(code(await committed(s, (u) => recordInUnit(s.deps, u, raw())))).toBe("already-routed");
    expect(routed(s)).toHaveLength(1);
  });
});

describe("redirectInUnit", () => {
  test("a unit that throws leaves the record unchanged and publishes nothing", async () => {
    const s = await setup();
    await s.routing.record(raw());
    const before = routed(s).length;
    const run = committed(s, async (unit) => {
      await redirectInUnit(s.deps, unit, P1, "m-1", { decision: "reply" });
      throw boom;
    });
    await expect(run).rejects.toBe(boom);
    const stored = await s.routing.get(P1, "m-1");
    expect(stored.ok && stored.value.redirects).toEqual([]);
    expect(routed(s)).toHaveLength(before);
  });

  test("a committed unit appends the redirect and publishes one message.routed", async () => {
    const s = await setup();
    await s.routing.record(raw());
    const before = routed(s).length;
    const result = await committed(s, (u) =>
      redirectInUnit(s.deps, u, P1, "m-1", { decision: "attach", changeId: "c-2" }),
    );
    expect(code(result)).toBe("ok");
    expect(routed(s)).toHaveLength(before + 1);
    expect(routed(s).at(-1)).toMatchObject({
      payload: { messageId: "m-1", decision: "attach", changeId: idOf("change", "c-2") },
    });
  });

  test("unknown message and invalid routing are refused like redirect", async () => {
    const s = await setup();
    expect(
      code(await committed(s, (u) => redirectInUnit(s.deps, u, P1, "m-9", { decision: "reply" }))),
    ).toBe("routing-not-found");
    expect(
      code(await committed(s, (u) => redirectInUnit(s.deps, u, P1, "m-9", { decision: "attach" }))),
    ).toBe("invalid-routing");
    expect(routed(s)).toEqual([]);
  });
});
