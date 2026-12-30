import { afterEach, describe, expect, test } from "bun:test";
import { type SessionId, type TimelineEvents, type WorkBrief } from "@livespec/contracts";
import type { Input } from "@livespec/inputs";
import { createBed, type Bed } from "../testing/index.ts";
import {
  CHANGE,
  mainRequest,
  openIdle,
  shapingRequest,
  SHAPING,
  scoutRequest,
  until,
} from "../testing/support.ts";
import { PROJECT } from "../testing/index.ts";
import type { StoredTrigger } from "../../src/store/index.ts";
import {
  effortContextOf,
  isContextInputKey,
  WORK_CONTEXT_TIMEOUT_MS,
} from "../../src/server/effort-context.ts";
import type { TurnRecord } from "../../src/domain/turn-record.ts";
import { shapingContextKey, shapingSourceKey } from "../../src/server/shaping-sessions.ts";

let bed: Bed;
afterEach(async () => {
  await bed.pool.dispose();
  await bed.dispose();
});

const BRIEF: WorkBrief = { kind: "change-main", name: "Add export" };

async function main(over: Parameters<typeof mainRequest>[0] = {}): Promise<SessionId> {
  bed = await createBed({ tier: "deep" });
  bed.decider.answerNext("session", {
    model: { agentId: "agent-a", modelId: "model-a" },
    effort: "medium",
    reason: "fits",
  });
  return openIdle(bed, mainRequest(over));
}

async function contextOf(id: SessionId, batch: readonly StoredTrigger[] = []) {
  const rec = await bed.repo.find(id);
  if (rec === undefined) throw new Error("no session");
  return effortContextOf({ deps: bed.deps }, rec, batch, []);
}

const putInput = async (
  id: SessionId,
  cls: "instruction" | "signal",
  text: string,
  key: string,
) => {
  const queued = await bed.pool.enqueue(id, {
    projectId: PROJECT,
    class: cls,
    text,
    idempotencyKey: key,
  });
  if (!queued.ok) throw new Error("enqueue failed");
  // Only delivered Inputs are events.
  await until(async () => {
    const got = await bed.queue.get(queued.value.id);
    return got.ok && got.value.state !== "queued";
  });
  return queued.value;
};

const triggerOf = (input: Input): StoredTrigger => ({
  inputId: input.id,
  sessionId: input.sessionId,
  trigger: { kind: "chat", id: `chat:${input.id}` },
  outcome: null,
  decisionId: null,
  decidedAt: null,
});

const attempts = (n: number): TimelineEvents => ({
  events: Array.from({ length: n }, (_, i) => ({
    at: new Date(2026, 11, 15, 10, 20 + i),
    type: "attempt" as const,
    round: i + 1,
    outcome: "red" as const,
  })),
  truncated: false,
});

describe("isContextInputKey", () => {
  test("A suffixed context is a context Input", async () => {
    bed = await createBed();
    expect(isContextInputKey("change:c-1:context:s-2")).toBe(true);
    expect(isContextInputKey("change:c-1:context")).toBe(true);
    expect(isContextInputKey("change:c-1:context:s-2:x")).toBe(false);
  });
});

describe("effortContextOf", () => {
  test("Milestone request carries the launch brief", async () => {
    const id = await main({ brief: BRIEF });
    bed.progress.phaseOf.set(CHANGE, "build");
    const ctx = await contextOf(id);
    expect(ctx.brief).toEqual(BRIEF);
    expect(ctx.role).toBe("main");
    expect(ctx.phaseKind).toBe("build");
  });

  test("Milestone without a brief sends no brief", async () => {
    const id = await main();
    expect((await contextOf(id)).brief).toBeUndefined();
  });

  test("Outcomes since creation", async () => {
    const id = await main();
    const rec = await bed.repo.find(id);
    bed.progress.outcomesOf.set(CHANGE, attempts(2));
    const ctx = await contextOf(id);
    expect(bed.progress.outcomeCalls).toEqual([
      { changeId: CHANGE, since: rec!.createdAt, limit: 20 },
    ]);
    expect(ctx.events?.events).toHaveLength(2);
  });

  test("Inputs without the context and the batch", async () => {
    const id = await main();
    await putInput(id, "instruction", "context", `change:${CHANGE}:context`);
    await putInput(id, "instruction", "keep the API stable", "k1");
    const chat = await putInput(id, "instruction", "look at this", "k2");
    const ctx = await contextOf(id, [triggerOf(chat)]);
    expect(ctx.events?.events.map((e) => e.type === "input" && e.text)).toEqual([
      "keep the API stable",
    ]);
  });

  test("Inputs with the same time keep the queue order", async () => {
    const id = await main();
    const first = await putInput(id, "instruction", "first", "o1");
    const second = await putInput(id, "instruction", "second", "o2");
    const at = new Date(2026, 11, 15, 10, 0);
    const listed = [
      { ...second, enqueuedAt: at },
      { ...first, enqueuedAt: at },
    ];
    expect(second.position).toBeGreaterThan(first.position);
    const rec = await bed.repo.find(id);
    const queue = { ...bed.deps.queue, list: async () => listed };
    const ctx = await effortContextOf({ deps: { ...bed.deps, queue } }, rec!, [], []);
    expect(ctx.events?.events.map((e) => e.type === "input" && e.text)).toEqual([
      "first",
      "second",
    ]);
  });

  test("Shaping session sends Inputs and no outcomes", async () => {
    bed = await createBed({ tier: "deep" });
    bed.decider.answerNext("session", {
      model: { agentId: "agent-a", modelId: "model-a" },
      effort: "medium",
      reason: "fits",
    });
    const id = await openIdle(bed, shapingRequest({ phaseKind: "specify" }));
    await putInput(id, "instruction", "context", shapingContextKey(SHAPING, id, 2));
    await putInput(id, "instruction", "old context", `shaping:${SHAPING}:context:${id}`);
    await putInput(id, "instruction", "answer text", "a1");
    await putInput(id, "signal", "added source", shapingSourceKey(SHAPING, 3));
    const ctx = await contextOf(id);
    expect(bed.progress.calls).toBe(0);
    expect(ctx.phaseKind).toBe("specify");
    expect(ctx.events?.events.map((e) => e.type === "input" && e.text)).toEqual([
      "answer text",
      "added source",
    ]);
  });

  test("Facts as at launch", async () => {
    bed = await createBed({ tier: "deep" });
    bed.decider.answerNext("session", {
      model: { agentId: "agent-a", modelId: "model-a" },
      effort: "medium",
      reason: "fits",
    });
    const id = await openIdle(
      bed,
      scoutRequest({
        role: "implementer",
        work: {
          kind: "implementer",
          difficulty: "medium",
          tags: [],
          files: ["db/migrations/002_add.ts"],
          fixRound: 0,
        },
      }),
    );
    const rec = await bed.repo.find(id);
    const ctx = await effortContextOf({ deps: bed.deps }, rec!, [], ["migration"]);
    expect(ctx.facts?.risky).toBe(true);
  });

  test("Long Input text is cut in the pool", async () => {
    const id = await main();
    await putInput(id, "instruction", "x".repeat(100_000), "long");
    const e = (await contextOf(id)).events?.events[0];
    expect(e?.type === "input" && e.text.length).toBe(500);
  });

  test("Sources are bounded with a flag", async () => {
    const id = await main();
    for (let i = 0; i < 25; i++) await putInput(id, "signal", `s${i}`, `k${i}`);
    const events = (await contextOf(id)).events;
    expect(events?.events).toHaveLength(20);
    expect(events?.truncated).toBe(true);
    const first = events?.events[0];
    expect(first?.type === "input" && first.text).toBe("s5");
  });

  test("Excluded Inputs do not count toward the bound", async () => {
    const id = await main();
    await putInput(id, "instruction", "context", `change:${CHANGE}:context`);
    for (let i = 0; i < 20; i++) await putInput(id, "signal", `s${i}`, `k${i}`);
    const chat = await putInput(id, "instruction", "batch", "kb");
    const events = (await contextOf(id, [triggerOf(chat)])).events;
    expect(events?.events).toHaveLength(20);
    expect(events?.truncated).toBe(false);
  });

  test("Failed progress read keeps the stored phase", async () => {
    const id = await main({ phaseKind: "plan" });
    bed.progress.failNext("phase");
    bed.progress.failNext("outcomes");
    const ctx = await contextOf(id);
    expect(ctx.phaseKind).toBe("plan");
    expect(ctx.events?.events).toEqual([]);
    const warn = bed.logger.logs.find((l) => l.level === "warn" && l.fields?.["part"] === "phase");
    expect(warn).toBeDefined();
  });

  test("Failed Input read keeps the decision", async () => {
    const id = await main();
    bed.progress.outcomesOf.set(CHANGE, attempts(1));
    const rec = await bed.repo.find(id);
    const failing = {
      ...bed.deps,
      queue: {
        ...bed.deps.queue,
        list: async (): Promise<readonly Input[]> => {
          throw new Error("db down");
        },
      },
    };
    const ctx = await effortContextOf({ deps: failing }, rec!, [], []);
    expect(ctx.events?.events.map((e) => e.type)).toEqual(["attempt"]);
    expect(bed.logger.logs.some((l) => l.level === "warn" && l.fields?.["part"] === "inputs")).toBe(
      true,
    );
  });

  const turnAt = (seq: number, over: Partial<TurnRecord> = {}): TurnRecord => ({
    seq,
    state: "completed",
    toolCalls: 1,
    failedToolCalls: 0,
    at: new Date(2026, 11, 15, 11, seq),
    ...over,
  });

  async function storeTurns(id: SessionId, turns: readonly TurnRecord[]): Promise<void> {
    for (const t of turns) await bed.repo.saveTurn(id, t);
  }

  const turnEventsOf = (events: TimelineEvents | undefined) =>
    (events?.events ?? []).filter((e) => e.type === "turn");

  test("Only the latest turns are sent", async () => {
    const id = await main();
    const worked = Array.from({ length: 7 }, (_, i) => turnAt(i + 1, { toolCalls: i + 1 }));
    await storeTurns(id, [...worked, turnAt(8, { toolCalls: 0 })]);
    const { events } = await contextOf(id);
    expect(turnEventsOf(events)).toEqual(
      worked.slice(2).map((t) => ({
        at: t.at,
        type: "turn",
        state: "completed",
        toolCalls: t.toolCalls,
        failedToolCalls: 0,
      })),
    );
    expect(events?.truncated).toBe(true);
  });

  test("Five turns are not marked as cut", async () => {
    const id = await main();
    await storeTurns(
      id,
      Array.from({ length: 5 }, (_, i) => turnAt(i + 1)),
    );
    const { events } = await contextOf(id);
    expect(turnEventsOf(events)).toHaveLength(5);
    expect(events?.truncated).toBe(false);
  });

  test("Session without recorded turns", async () => {
    const id = await main();
    const { events } = await contextOf(id);
    expect(turnEventsOf(events)).toEqual([]);
    expect(events?.truncated).toBe(false);
    expect(bed.logger.logs.filter((l) => l.level === "warn")).toEqual([]);
  });

  test("Failed turn read keeps the decision", async () => {
    const id = await main();
    await putInput(id, "instruction", "keep the API stable", "k1");
    await storeTurns(id, [turnAt(1)]);
    bed.repo.latestTurns = async () => {
      throw new Error("db down");
    };
    const { events } = await contextOf(id);
    expect(events?.events.map((e) => e.type)).toEqual(["input"]);
    expect(bed.logger.logs.some((l) => l.level === "warn" && l.fields?.["part"] === "turns")).toBe(
      true,
    );
  });

  test("Shaping session sends its turns", async () => {
    bed = await createBed({ tier: "deep" });
    bed.decider.answerNext("session", {
      model: { agentId: "agent-a", modelId: "model-a" },
      effort: "medium",
      reason: "fits",
    });
    const id = await openIdle(bed, shapingRequest({ phaseKind: "specify" }));
    await storeTurns(id, [turnAt(1, { toolCalls: 2, failedToolCalls: 2 })]);
    expect(turnEventsOf((await contextOf(id)).events)).toEqual([
      expect.objectContaining({ toolCalls: 2, failedToolCalls: 2 }),
    ]);
  });

  /** Waits until the hanging read has registered its timeout (reads that answered cancel theirs). */
  const readsStarted = (before: number) => until(() => bed.timers.pending() > before);

  const timeoutWarnings = () =>
    bed.logger.logs.filter((l) => l.level === "warn" && l.fields?.["part"] === "phase");

  test("Hanging progress read is a failure", async () => {
    const id = await main({ phaseKind: "plan" });
    const release = bed.progress.hangNext("phase");
    const before = bed.timers.pending();
    const pending = contextOf(id);
    await readsStarted(before);
    bed.timers.tick(WORK_CONTEXT_TIMEOUT_MS);
    const ctx = await pending;
    expect(ctx.phaseKind).toBe("plan");
    expect(timeoutWarnings().map((l) => l.fields?.["error"])).toEqual(["timeout"]);
    release();
  });

  test("Hanging turn read is a failure", async () => {
    const id = await main();
    await putInput(id, "instruction", "keep the API stable", "k1");
    await storeTurns(id, [turnAt(1)]);
    let release: () => void = () => undefined;
    bed.repo.latestTurns = () => new Promise((resolve) => (release = () => resolve([])));
    const before = bed.timers.pending();
    const pending = contextOf(id);
    await until(() => bed.timers.pending() === before + 1);
    bed.timers.tick(WORK_CONTEXT_TIMEOUT_MS);
    const { events } = await pending;
    expect(events?.events.map((e) => e.type)).toEqual(["input"]);
    const warnings = bed.logger.logs.filter((l) => l.level === "warn");
    expect(warnings.map((l) => [l.fields?.["part"], l.fields?.["error"]])).toEqual([
      ["turns", "timeout"],
    ]);
    release();
  });

  test("Late progress answer is ignored", async () => {
    const id = await main({ phaseKind: "plan" });
    bed.progress.phaseOf.set(CHANGE, "build");
    const release = bed.progress.hangNext("phase");
    const before = bed.timers.pending();
    const pending = contextOf(id);
    await readsStarted(before);
    bed.timers.tick(WORK_CONTEXT_TIMEOUT_MS);
    const ctx = await pending;
    const snapshot = structuredClone(ctx);
    release();
    await Promise.resolve();
    await Promise.resolve();
    expect(ctx).toEqual(snapshot);
    expect(ctx.phaseKind).toBe("plan");
    expect(timeoutWarnings()).toHaveLength(1);
  });

  test("Late rejection after the timeout logs no second warning", async () => {
    const id = await main({ phaseKind: "plan" });
    const release = bed.progress.hangNext("phase");
    const before = bed.timers.pending();
    const pending = contextOf(id);
    await readsStarted(before);
    bed.timers.tick(WORK_CONTEXT_TIMEOUT_MS);
    await pending;
    release(new Error("late failure"));
    // Enough turns for the rejection to reach the read's catch.
    for (let i = 0; i < 10; i++) await Promise.resolve();
    expect(timeoutWarnings().map((l) => l.fields?.["error"])).toEqual(["timeout"]);
  });
});
