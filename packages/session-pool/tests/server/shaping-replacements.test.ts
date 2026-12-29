import { afterEach, describe, expect, test } from "bun:test";
import { idOf, type ShapingId } from "@livespec/contracts";
import {
  shapingContextKey,
  type ShapingSessions,
  type ShapingSessionsDeps,
} from "../../src/server/shaping-sessions.ts";
import { createBed, type Bed, type ManualTimers } from "../testing/index.ts";
import { SHAPING, stateOf, until } from "../testing/support.ts";
import {
  addSource,
  BED,
  contextKeysOf,
  contextRead,
  failLaunch,
  failOne,
  pass,
  rows,
  setup,
  workAndExit,
} from "./shaping-support.ts";

const OTHER = idOf("shaping", "shaping-2");
const SPENT = "shaping session replacement budget spent";
const DAY = 86_400_000;

let bed: Bed;
afterEach(async () => {
  await bed.pool.dispose();
  await bed.dispose();
});

const errors = () => bed.logger.logs.filter((l) => l.level === "error");
const budgetErrors = () => errors().filter((l) => l.msg === SPENT);

const newest = async (id: ShapingId = SHAPING) => {
  const last = (await rows(bed, id)).at(-1);
  if (last === undefined) throw new Error("no session");
  return last;
};

const opened = (count: number, id: ShapingId = SHAPING) =>
  until(async () => (await rows(bed, id)).length === count);

const exitNewest = async (id: ShapingId = SHAPING) => workAndExit(bed, (await newest(id)).id);

/** A service whose generation 1 session worked, exited and now waits for its replacement. */
async function waiting(over: Partial<ShapingSessionsDeps> = {}) {
  bed = await createBed(BED);
  const service = setup(bed, over);
  await service.sessions.ensure(SHAPING);
  await exitNewest();
  await service.sessions.ensure(SHAPING);
  return service;
}

async function twoWaiting() {
  const service = await waiting();
  await service.sessions.ensure(OTHER);
  await exitNewest(OTHER);
  await service.sessions.ensure(OTHER);
  return service;
}

/**
 * Lets every session up to generation `last` work and exit `workMs` after its opening, ensuring
 * after each exit; the ensure after `last` is the one under test.
 */
async function runUntil(
  sessions: ShapingSessions,
  timers: ManualTimers,
  last: number,
  workMs = 0,
): Promise<void> {
  await sessions.ensure(SHAPING);
  for (let generation = 1; generation <= last; generation++) {
    bed.clock.advance(workMs);
    await exitNewest();
    await sessions.ensure(SHAPING);
    if (generation === last) return;
    pass(bed, timers, 90_000);
    await opened(generation + 1);
  }
}

/** A service whose 30-minute budget is spent: six sessions, the last one failed and ensured. */
async function spentWindow() {
  bed = await createBed(BED);
  const service = setup(bed);
  await runUntil(service.sessions, service.timers, 6);
  return service;
}

async function spentDay() {
  bed = await createBed(BED);
  const service = setup(bed);
  await runUntil(service.sessions, service.timers, 21, 600_000);
  return service;
}

describe("Shaping session replacement delay", () => {
  test("first replacement waits 10 seconds", async () => {
    const { timers } = await waiting();
    expect(await rows(bed)).toHaveLength(1);
    expect(timers.pending()).toBe(1);
    pass(bed, timers, 9999);
    expect(timers.pending()).toBe(1);
    expect(await rows(bed)).toHaveLength(1);
    pass(bed, timers, 1);
    await opened(2);
    expect((await newest()).generation).toBe(2);
  });

  test("delays grow with the replacements in the window", async () => {
    bed = await createBed(BED);
    const { sessions, timers } = setup(bed);
    await sessions.ensure(SHAPING);
    let count = 1;
    for (const delay of [10_000, 30_000, 90_000, 90_000]) {
      await exitNewest();
      await sessions.ensure(SHAPING);
      pass(bed, timers, delay - 1);
      expect(timers.pending()).toBe(1);
      expect(await rows(bed)).toHaveLength(count);
      pass(bed, timers, 1);
      await opened(++count);
    }
  });

  test("an elapsed delay adds no wait", async () => {
    bed = await createBed(BED);
    const { sessions, timers } = setup(bed);
    await sessions.ensure(SHAPING);
    await exitNewest();
    bed.clock.advance(600_000);
    await sessions.ensure(SHAPING);
    expect((await newest()).generation).toBe(2);
    expect(timers.pending()).toBe(0);
  });
});

describe("waiting Shaping session replacement", () => {
  test("ensuring again while a replacement waits opens one session", async () => {
    bed = await createBed(BED);
    const { sessions, answers, timers } = setup(bed);
    await sessions.ensure(SHAPING);
    await contextRead(bed, (await newest()).id);
    await exitNewest();
    await sessions.ensure(SHAPING);
    for (let i = 0; i < 2; i++) {
      pass(bed, timers, 4000);
      addSource(answers);
      await sessions.ensure(SHAPING);
      expect(timers.pending()).toBe(1);
    }
    expect(await rows(bed)).toHaveLength(1);
    pass(bed, timers, 2000);
    await opened(2);
    const second = await newest();
    expect(second.generation).toBe(2);
    await until(async () => (await contextKeysOf(bed, second.id)).length > 0);
    expect(await contextKeysOf(bed, second.id)).toEqual([shapingContextKey(SHAPING, second.id, 2)]);
    expect(timers.pending()).toBe(0);
  });

  test("a timer that fires early waits for the rest", async () => {
    const { timers } = await waiting();
    bed.clock.advance(9999);
    timers.tick(10_000);
    await until(() => timers.pending() === 1);
    expect(await rows(bed)).toHaveLength(1);
    pass(bed, timers, 1);
    await opened(2);
    expect((await newest()).generation).toBe(2);
    expect(timers.pending()).toBe(0);
  });

  test("a failing scheduled ensure is logged", async () => {
    bed = await createBed(BED);
    const { sessions, timers } = setup(bed, {
      pool: {
        open: bed.pool.open,
        close: bed.pool.close,
        enqueue: bed.pool.enqueue,
        replace: async () => {
          throw new Error("boom");
        },
      },
    });
    await sessions.ensure(SHAPING);
    await exitNewest();
    await sessions.ensure(SHAPING);
    pass(bed, timers, 10_000);
    await until(() => errors().length > 0);
    expect(errors()).toEqual([
      {
        level: "error",
        msg: "shaping session replacement failed",
        fields: { shapingId: SHAPING, error: "Error" },
      },
    ]);
  });

  test("an ensure that cannot read the sessions keeps the waiting replacement", async () => {
    let broken = false;
    bed = await createBed(BED);
    const { sessions, timers } = setup(bed, {
      repo: {
        listBySubject: async (subject) => {
          if (broken) throw new Error("boom");
          return bed.repo.listBySubject(subject);
        },
      },
    });
    await sessions.ensure(SHAPING);
    await exitNewest();
    await sessions.ensure(SHAPING);
    broken = true;
    await expect(sessions.ensure(SHAPING)).rejects.toThrow("boom");
    broken = false;
    expect(timers.pending()).toBe(1);
    pass(bed, timers, 10_000);
    await opened(2);
  });
});

describe("Shaping session replacement budget", () => {
  test("sessions that finish a turn and exit are stopped", async () => {
    const { timers } = await spentWindow();
    expect(await rows(bed)).toHaveLength(6);
    expect(timers.pending()).toBe(0);
    expect(budgetErrors().map((l) => l.fields)).toEqual([
      { shapingId: SHAPING, count: 5, windowMs: 1_800_000 },
    ]);
  });

  test("sessions that work longer are stopped by the daily limit", async () => {
    const { timers } = await spentDay();
    expect(await rows(bed)).toHaveLength(21);
    expect(timers.pending()).toBe(0);
    expect(budgetErrors().map((l) => l.fields)).toEqual([
      { shapingId: SHAPING, count: 20, windowMs: DAY },
    ]);
  });

  test("the daily limit passes", async () => {
    const { sessions } = await spentDay();
    bed.clock.advance(DAY);
    await sessions.ensure(SHAPING);
    expect((await newest()).generation).toBe(22);
  });

  test("the window alone opens nothing", async () => {
    const { timers } = await spentWindow();
    expect(timers.pending()).toBe(0);
    pass(bed, timers, 1_800_000);
    expect(await rows(bed)).toHaveLength(6);
  });

  test("an ensure after the window opens again", async () => {
    const { sessions, answers, timers } = await spentWindow();
    pass(bed, timers, 1_800_000);
    addSource(answers);
    await sessions.ensure(SHAPING);
    const last = await newest();
    expect(last.generation).toBe(7);
    expect(await contextKeysOf(bed, last.id)).toEqual([shapingContextKey(SHAPING, last.id, 1)]);
  });

  test("an ensure within the window is refused", async () => {
    const { sessions, answers } = await spentWindow();
    addSource(answers);
    await sessions.ensure(SHAPING);
    expect(await rows(bed)).toHaveLength(6);
    const spent = { shapingId: SHAPING, count: 5, windowMs: 1_800_000 };
    expect(budgetErrors().map((l) => l.fields)).toEqual([spent, spent]);
  });

  test("the count survives a restart", async () => {
    await spentWindow();
    const restarted = setup(bed);
    await restarted.sessions.ensure(SHAPING);
    expect(await rows(bed)).toHaveLength(6);
    expect(restarted.timers.pending()).toBe(0);
  });

  test("the failure cap answers first", async () => {
    bed = await createBed(BED);
    failLaunch(bed);
    const { sessions, timers } = setup(bed);
    for (let i = 0; i < 3; i++) await failOne(bed, sessions);
    await sessions.ensure(SHAPING);
    expect(errors().map((l) => l.msg)).toEqual(["shaping session failure cap reached"]);
    expect(timers.pending()).toBe(0);
  });
});

describe("retry past the replacement limits", () => {
  test("a retry passes a spent budget once", async () => {
    const { sessions, timers } = await spentWindow();
    await sessions.ensure(SHAPING, { retry: true });
    expect((await newest()).generation).toBe(7);
    await exitNewest();
    await sessions.ensure(SHAPING);
    expect(await rows(bed)).toHaveLength(7);
    expect(timers.pending()).toBe(0);
    expect(budgetErrors().at(-1)?.fields).toMatchObject({ count: 6 });
  });

  test("a retry replaces a waiting replacement", async () => {
    const { sessions, timers } = await waiting();
    await sessions.ensure(SHAPING, { retry: true });
    expect((await newest()).generation).toBe(2);
    expect(timers.pending()).toBe(0);
    pass(bed, timers, 10_000);
    expect(await rows(bed)).toHaveLength(2);
  });
});

describe("cancelling a waiting replacement", () => {
  test("closing cancels the waiting replacement", async () => {
    const { sessions, timers } = await waiting();
    await sessions.close(SHAPING);
    expect(timers.pending()).toBe(0);
    pass(bed, timers, 10_000);
    expect(await rows(bed)).toHaveLength(1);
  });

  test("another Shaping's replacement is not affected", async () => {
    const { sessions, timers } = await twoWaiting();
    expect(timers.pending()).toBe(2);
    await sessions.close(OTHER);
    expect(timers.pending()).toBe(1);
    pass(bed, timers, 10_000);
    await opened(2);
    expect(await rows(bed, OTHER)).toHaveLength(1);
    expect(await stateOf(bed, (await newest(OTHER)).id)).toBe("failed");
  });

  test("disposing cancels every waiting replacement", async () => {
    const { sessions, timers } = await twoWaiting();
    sessions.dispose();
    expect(timers.pending()).toBe(0);
    pass(bed, timers, 10_000);
    expect(await rows(bed)).toHaveLength(1);
    expect(await rows(bed, OTHER)).toHaveLength(1);
  });

  test("a running ensure schedules nothing after disposing", async () => {
    bed = await createBed(BED);
    let gate: Promise<void> | undefined;
    let held = false;
    const { sessions, timers } = setup(bed, {
      repo: {
        listBySubject: async (subject) => {
          if (gate !== undefined) {
            held = true;
            await gate;
          }
          return bed.repo.listBySubject(subject);
        },
      },
    });
    await sessions.ensure(SHAPING);
    await exitNewest();
    let release: () => void = () => undefined;
    gate = new Promise<void>((resolve) => (release = resolve));
    const ensured = sessions.ensure(SHAPING);
    await until(() => held);
    sessions.dispose();
    release();
    await ensured;
    expect(timers.pending()).toBe(0);
    expect(await rows(bed)).toHaveLength(1);
  });
});

describe("an agent that never finishes starting", () => {
  test("Silent Shaping agent", async () => {
    bed = await createBed(BED);
    bed.port.holdStarts();
    const { sessions, timers } = setup(bed);
    const first = sessions.ensure(SHAPING);
    await until(async () => (await rows(bed)).length === 1);
    const limitPasses = async () => {
      const { id } = await newest();
      await until(() => bed.port.isStarting(id));
      bed.timers.tick(120_000);
      await until(async () => (await stateOf(bed, id)) === "failed");
      await sessions.ensure(SHAPING);
    };
    await limitPasses();
    expect(await first).toBe("opened");
    pass(bed, timers, 9999);
    expect(await rows(bed)).toHaveLength(1);
    pass(bed, timers, 1);
    await opened(2);
    await limitPasses();
    pass(bed, timers, 30_000);
    await opened(3);
    await limitPasses();
    expect(errors().map((l) => l.msg)).toEqual(["shaping session failure cap reached"]);
    expect(timers.pending()).toBe(0);
  });
});
