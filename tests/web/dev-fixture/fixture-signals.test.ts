import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { InMemoryEventBus, SequentialIdGenerator } from "@livespec/contracts/fakes";
import { countingBoard } from "../../../apps/web/src/lib/features/dev-fixture/server/board-counter.ts";
import { createFixtureGates } from "../../../apps/web/src/lib/features/dev-fixture/server/fixture-gates.ts";
import { createFixtureSessions } from "../../../apps/web/src/lib/features/dev-fixture/server/fixture-sessions.ts";

import { createFixtureSignals } from "../../../apps/web/src/lib/features/dev-fixture/server/fixture-signals.ts";

const fixtureMainSessions = createFixtureSessions(() => Promise.reject(new Error("no pool here")));

const P1 = idOf("project", "p1");
const P2 = idOf("project", "p2");
const C1 = idOf("change", "c1");
const S1 = idOf("shaping", "s1");

function setup() {
  const bus = new InMemoryEventBus();
  return { bus, signals: createFixtureSignals(async () => bus, new SequentialIdGenerator()) };
}

describe("fixture signals", () => {
  test("reasons set for a change are returned by signals(projectId) only for that project", async () => {
    const { signals } = setup();
    await signals.set({
      projectId: P1,
      changeId: C1,
      reasons: [{ code: "open-request", detail: "x" }],
    });
    expect(await signals.changes.signals(P1)).toEqual(
      new Map([[C1, [{ code: "open-request", detail: "x" }]]]),
    );
    expect((await signals.changes.signals(P2)).size).toBe(0);
  });

  test("empty reasons remove the change's entry", async () => {
    const { signals } = setup();
    await signals.set({ projectId: P1, changeId: C1, reasons: [{ code: "external-wait" }] });
    await signals.set({ projectId: P1, changeId: C1, reasons: [] });
    expect((await signals.changes.signals(P1)).size).toBe(0);
  });

  test("a Shaping with reasons is pending", async () => {
    const { signals } = setup();
    await signals.set({ projectId: P1, shapingId: S1, reasons: [{ code: "open-request" }] });
    expect(await signals.shapings.pending(P1)).toEqual(new Set([S1]));
    expect((await signals.shapings.pending(P2)).size).toBe(0);
  });

  test("setting publishes one request.opened for the project", async () => {
    const { bus, signals } = setup();
    await signals.set({ projectId: P1, changeId: C1, reasons: [{ code: "open-request" }] });
    expect(bus.published.map((e) => [e.type, "projectId" in e ? e.projectId : undefined])).toEqual([
      ["request.opened", P1],
    ]);
  });

  test("a shipping problem is a reason of the change and publishes one shipment.changed only", async () => {
    const { bus, signals } = setup();
    await signals.setShippingProblem({ projectId: P1, changeId: C1, message: "no push" });
    expect((await signals.changes.signals(P1)).get(C1)).toEqual([
      { code: "system-problem", detail: "no push" },
    ]);
    expect(bus.published).toHaveLength(1);
    expect(bus.published[0]).toMatchObject({
      type: "shipment.changed",
      projectId: P1,
      payload: { changeId: C1, version: 1 },
    });
  });

  test("clear empties every signal", async () => {
    const { signals } = setup();
    await signals.set({ projectId: P1, changeId: C1, reasons: [{ code: "open-request" }] });
    await signals.set({ projectId: P1, shapingId: S1, reasons: [{ code: "open-request" }] });
    signals.clear();
    expect((await signals.changes.signals(P1)).size).toBe(0);
    expect((await signals.shapings.pending(P1)).size).toBe(0);
  });
});

describe("fixture main sessions", () => {
  test("open and replace answer a numbered session, interrupt and close are no-ops", async () => {
    const a = await fixtureMainSessions.open({ projectId: P1, changeId: C1, generation: 1 });
    const b = await fixtureMainSessions.replace({
      changeId: C1,
      from: idOf("session", "fixture-session-1"),
      generation: 2,
    });
    expect(a).toEqual({ ok: true, value: idOf("session", "fixture-session-1") });
    expect(b).toEqual({ ok: true, value: idOf("session", "fixture-session-2") });
    expect((await fixtureMainSessions.interrupt(idOf("session", "s"))).ok).toBe(true);
    await fixtureMainSessions.close(idOf("session", "s"));
  });
});

describe("fixture gates", () => {
  const fallback = {
    approved: async () => false,
    escalated: async () => true,
  };

  test("approves every phase of an approved change and defers otherwise", async () => {
    const gates = createFixtureGates(async () => fallback);
    gates.approve(C1);
    expect(await gates.approved(C1, "plan", 2)).toBe(true);
    expect(await gates.approved(idOf("change", "c2"), "plan", 1)).toBe(false);
    expect(await gates.escalated(C1, "plan", 1)).toBe(true);
  });

  test("clear drops the approvals", async () => {
    const gates = createFixtureGates(async () => fallback);
    gates.approve(C1);
    gates.clear();
    expect(await gates.approved(C1, "plan", 1)).toBe(false);
  });
});

describe("countingBoard", () => {
  test("counts reads and versions and resets", async () => {
    const board = countingBoard({
      read: async () => ({ version: "1.1", changes: [], shapings: [] }),
      version: async () => "1.1",
    });
    await board.read(P1);
    await board.read(P1);
    await board.version(P1);
    expect(board.calls()).toEqual({ reads: 2, versions: 1 });
    board.reset();
    expect(board.calls()).toEqual({ reads: 0, versions: 0 });
  });
});
