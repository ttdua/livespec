import { afterEach, describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { ManualClock } from "@livespec/contracts/fakes";
import type { OutboxTables } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import { changesMigrations, type ChangesTables } from "../../src/store/index.ts";
import { FakeInputSink, FakeMainSessions, FakeStuckRequests } from "./ports.ts";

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

describe("FakeStuckRequests", () => {
  const stores: (() => Promise<void>)[] = [];
  afterEach(async () => {
    await Promise.all(stores.splice(0).map((dispose) => dispose()));
  });

  async function stuckRequests() {
    const store = await createTestStore<OutboxTables & ChangesTables>({
      modules: [changesMigrations],
    });
    stores.push(() => store.dispose());
    return new FakeStuckRequests(store.db, new ManualClock(new Date("2026-12-20T10:00:00Z")));
  }

  test("a rolled back transaction drops the raised request", async () => {
    const s = await stuckRequests();
    const kept = await s.raise({ changeId: a, iterations: 3, reason: "r" });
    const run = s.transact(async (_unit, stuck) => {
      await stuck.raise({ changeId: a, iterations: 4, reason: "r" });
      throw new Error("boom");
    });
    await expect(run).rejects.toThrow("boom");
    expect(s.raised.map((r) => r.id)).toEqual([kept]);
  });

  test("raise is idempotent per change and iterations", async () => {
    const s = await stuckRequests();
    const one = await s.raise({ changeId: a, iterations: 3, reason: "r" });
    const two = await s.raise({ changeId: a, iterations: 3, reason: "r" });
    const three = await s.raise({ changeId: a, iterations: 4, reason: "r" });
    expect(two).toBe(one);
    expect(three).not.toBe(one);
    expect(s.raised).toHaveLength(2);
  });

  test("answer follows setAnswer, and another change's request is not allowing", async () => {
    const s = await stuckRequests();
    const id = await s.raise({ changeId: a, iterations: 3, reason: "r" });
    expect(await s.answer({ changeId: a, id })).toBe("pending");
    s.setAnswer(id, "allowing");
    expect(await s.answer({ changeId: a, id })).toBe("allowing");
    expect(await s.answer({ changeId: b, id })).toBe("not-allowing");
  });
});
