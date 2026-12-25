import { afterEach, describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { ManualClock } from "@livespec/contracts/fakes";
import type { OutboxTables } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import { changesMigrations, type ChangesTables } from "../../src/store/index.ts";
import {
  FakeChangeClosing,
  FakeChangeUnits,
  FakeInputSink,
  FakeMainSessions,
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
    const first = await s.open({ projectId: project, changeId: a, generation: 1 });
    expect(!first.ok && first.error.code).toBe("unavailable");
    expect((await s.open({ projectId: project, changeId: a, generation: 1 })).ok).toBe(true);
  });

  test("open is idempotent per change and generation", async () => {
    const s = new FakeMainSessions();
    const one = await s.open({ projectId: project, changeId: a, generation: 1 });
    const two = await s.open({ projectId: project, changeId: a, generation: 1 });
    const next = await s.open({ projectId: project, changeId: a, generation: 2 });
    expect(one.ok && two.ok && next.ok).toBe(true);
    if (one.ok && two.ok && next.ok) {
      expect(two.value).toBe(one.value);
      expect(next.value).not.toBe(one.value);
    }
    expect(s.opened).toHaveLength(2);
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
    const units = new FakeChangeUnits(store.db, clock, requests, closings);
    const kept = await requests.raise({ changeId: a, iterations: 3, reason: "r" });
    await closings.returned({ projectId: project, changeId: a });
    const run = units.transact(async (_unit, { stuck, closing }) => {
      await stuck.raise({ changeId: a, iterations: 4, reason: "r" });
      await closing.abandoned({ projectId: project, changeId: a });
      throw new Error("boom");
    });
    await expect(run).rejects.toThrow("boom");
    expect(requests.raised.map((r) => r.id)).toEqual([kept]);
    expect(closings.calls).toEqual([{ kind: "returned", projectId: project, changeId: a }]);
  });
});

describe("FakeStuckRequests", () => {
  test("raise is idempotent per change and iterations", async () => {
    const s = new FakeStuckRequests();
    const one = await s.raise({ changeId: a, iterations: 3, reason: "r" });
    const two = await s.raise({ changeId: a, iterations: 3, reason: "r" });
    const three = await s.raise({ changeId: a, iterations: 4, reason: "r" });
    expect(two).toBe(one);
    expect(three).not.toBe(one);
    expect(s.raised).toHaveLength(2);
  });

  test("answer follows setAnswer, and another change's request is not allowing", async () => {
    const s = new FakeStuckRequests();
    const id = await s.raise({ changeId: a, iterations: 3, reason: "r" });
    expect(await s.answer({ changeId: a, id })).toBe("pending");
    s.setAnswer(id, "allowing");
    expect(await s.answer({ changeId: a, id })).toBe("allowing");
    expect(await s.answer({ changeId: b, id })).toBe("not-allowing");
  });
});
