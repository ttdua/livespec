import { afterEach, describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { ManualClock } from "@livespec/contracts/fakes";
import type { OutboxTables } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import { changesMigrations, type ChangesTables } from "../../src/store/index.ts";
import {
  FakeChangeClosing,
  FakeChangeUnits,
  FakeGateStatus,
  FakeInputSink,
  FakeMainSessions,
  FakeSpecDeltas,
  FakeStuckRequests,
} from "./ports.ts";

const project = idOf("project", "p1");
const a = idOf("change", "a");
const b = idOf("change", "b");

describe("FakeInputSink", () => {
  test("the same key twice keeps one input", async () => {
    const sink = new FakeInputSink();
    const req = { projectId: project, sessionId: idOf("session", "s"), key: "k", text: "t" };
    await sink.enqueue(req);
    await sink.enqueue(req);
    expect(sink.inputs).toHaveLength(1);
  });

  test("failNext refuses once with invalid-input", async () => {
    const sink = new FakeInputSink();
    sink.failNext();
    const req = { projectId: project, sessionId: idOf("session", "s"), key: "k", text: "t" };
    const first = await sink.enqueue(req);
    expect(!first.ok && first.error.code).toBe("invalid-input");
    expect((await sink.enqueue(req)).ok).toBe(true);
    expect(sink.inputs).toHaveLength(1);
  });
});

describe("FakeMainSessions", () => {
  test("failNext fails once with unavailable", async () => {
    const s = new FakeMainSessions();
    s.failNext();
    const first = await s.open({ projectId: project, changeId: a });
    expect(!first.ok && first.error.code).toBe("unavailable");
    expect((await s.open({ projectId: project, changeId: a })).ok).toBe(true);
  });

  test("open answers the session of the change until it has ended", async () => {
    const s = new FakeMainSessions();
    const one = await s.open({ projectId: project, changeId: a });
    const two = await s.open({ projectId: project, changeId: a });
    const other = await s.open({ projectId: project, changeId: b });
    expect(two).toEqual(one);
    expect(other).not.toEqual(one);
    s.end(a);
    expect(await s.open({ projectId: project, changeId: a })).not.toEqual(one);
    expect(s.opened).toHaveLength(3);
  });
});

describe("FakeChangeUnits", () => {
  const stores: (() => Promise<void>)[] = [];
  afterEach(async () => {
    await Promise.all(stores.splice(0).map((dispose) => dispose()));
  });

  test("a rolled back transaction restores the stuck and closing fakes", async () => {
    const store = await createTestStore<OutboxTables & ChangesTables>({
      modules: [changesMigrations],
    });
    stores.push(() => store.dispose());
    const clock = new ManualClock(new Date("2026-12-20T10:00:00Z"));
    const requests = new FakeStuckRequests();
    const closings = new FakeChangeClosing();
    const units = new FakeChangeUnits(store.db, clock, {
      stuck: requests,
      closing: closings,
      gates: new FakeGateStatus(),
      deltas: new FakeSpecDeltas(),
    });
    const kept = await requests.raise({ changeId: a, iterations: 3, reason: "r" });
    await closings.returned({ projectId: project, changeId: a });
    const run = units.transact(async (_unit, { stuck, closing }) => {
      await stuck.raise({ changeId: a, iterations: 4, reason: "r" });
      await closing.abandoned({ projectId: project, changeId: a });
      throw new Error("boom");
    });
    await expect(run).rejects.toThrow("boom");
    expect(requests.raised.map((r) => r.id)).toEqual([kept.id]);
    expect(closings.calls).toEqual([{ kind: "returned", projectId: project, changeId: a }]);
  });
});

describe("FakeStuckRequests", () => {
  test("raise answers the open request of the change and iterations", async () => {
    const s = new FakeStuckRequests();
    const one = await s.raise({ changeId: a, iterations: 3, reason: "r" });
    const two = await s.raise({ changeId: a, iterations: 3, reason: "r" });
    const three = await s.raise({ changeId: a, iterations: 4, reason: "r" });
    expect(one.was).toBe("first");
    expect(two).toEqual({ id: one.id, was: "stored" });
    expect(three.id).not.toBe(one.id);
    expect(s.raised).toHaveLength(2);
  });

  test("raise asks again only after an answer that does not allow the return", async () => {
    const s = new FakeStuckRequests();
    const cap = { changeId: a, iterations: 3 };
    const one = await s.raise({ ...cap, reason: "r" });
    s.setAnswer(one.id, "not-allowing");
    const two = await s.raise({ ...cap, reason: "r2" });
    expect(two.was).toBe("again");
    expect(two.id).not.toBe(one.id);
    s.setAnswer(two.id, "allowing");
    expect(await s.raise({ ...cap, reason: "r3" })).toEqual({ id: two.id, was: "stored" });
    expect(await s.latest(cap)).toEqual({ id: two.id, answer: "allowing" });
  });

  test("latest follows setAnswer, per change and iterations", async () => {
    const s = new FakeStuckRequests();
    expect(await s.latest({ changeId: a, iterations: 3 })).toBeUndefined();
    const { id } = await s.raise({ changeId: a, iterations: 3, reason: "r" });
    expect(await s.latest({ changeId: a, iterations: 3 })).toEqual({ id, answer: "pending" });
    expect(await s.latest({ changeId: b, iterations: 3 })).toBeUndefined();
  });
});
