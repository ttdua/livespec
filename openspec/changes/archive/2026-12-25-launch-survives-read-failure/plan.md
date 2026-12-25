# Launch Survives Read Failure Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md`.

**Goal:** A waiting launch or wake whose attempt throws keeps waiting and is served by a later scheduler run.

**Architecture:** The scheduler's `serve` turns a throw into the outcome `waiting` instead of `dropped`. The existing pass and loop rules then keep the request, try it once per pass and end the run (design D1, D2).

**Tech Stack:** TypeScript, Bun, `bun:test`.

## Global Constraints

- `bun` / `bunx` only; no new dependency.
- No comments in production code except JSDoc that states the contract for the caller.
- Tests live in `packages/session-pool/tests/`, never under `src/`.
- No lint suppressions, no retries or raised timeouts in tests.
- The log carries the error name only, never the message.
- Never edit `openspec/specs/`.

## Review Focus

- A read that never recovers: one attempt per run, no busy loop (test "Lasting failure is tried once per run").
- A broken launch ahead of a healthy one: the healthy one still starts (test "Failed request does not hold up the others").
- A wake that failed after it took a slot: the slot is free again and the Input arrives once (test "Wake survives a failure after its slot").
- A session stopped while its launch keeps failing: it stays closed (test "Stopped session is not tried again").
- An error message with a secret: it does not reach the log (exact log fields in "Lasting failure is tried once per run").

---

## Contracts

None – the change alters no type, signature, config key or file format. `ServeOutcome` keeps its values; the log `scheduled request failed` gains the field `error`.

---

## Task 1: Keep the request of a failed attempt — implements 1

**Covers:** 1.1, 1.2, 1.3
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Modify: `packages/session-pool/src/server/scheduler.ts` (`serve` and its JSDoc)
- Create: `packages/session-pool/tests/server/failed-attempt.test.ts`

**Interfaces:** Consumes `errorName(error: unknown): string`, already imported in `scheduler.ts`. Produces nothing new.

- [ ] **Step 1: Write the failing tests** in `packages/session-pool/tests/server/failed-attempt.test.ts`:

```ts
import { afterEach, describe, expect, test } from "bun:test";
import { domainError, err, idOf, type SessionId } from "@livespec/contracts";
import { ManualClock } from "@livespec/contracts/fakes";
import { createScheduler } from "../../src/server/scheduler.ts";
import { createBed, recordingLogger, type Bed } from "../testing/index.ts";
import {
  endedReasons,
  enqueueOk,
  openIdle,
  openOk,
  schedulerPass,
  scoutRequest,
  stateOf,
  until,
} from "../testing/support.ts";

let bed: Bed;

type Failures = { fail(times: number): void; calls(): number };

/** Wraps a call so that its next `times` calls after `fail` throw; `calls` counts since then. */
function failable<A extends unknown[], R>(
  call: (...args: A) => Promise<R>,
): Failures & { call: (...args: A) => Promise<R> } {
  let left = 0;
  let calls = 0;
  return {
    call: async (...args) => {
      calls += 1;
      if (left === 0) return call(...args);
      left -= 1;
      throw new TypeError("secret detail");
    },
    fail: (times) => {
      left = times;
      calls = 0;
    },
    calls: () => calls,
  };
}

function failSettings(times: number): Failures {
  const f = failable(bed.deps.projects.settings);
  bed.deps.projects.settings = f.call;
  f.fail(times);
  return f;
}

async function launchAfterOneFailure(failures: Failures): Promise<SessionId> {
  const id = await openOk(bed, scoutRequest());
  await until(() => failures.calls() >= 1);
  await schedulerPass(bed);
  await until(async () => (await stateOf(bed, id)) === "idle");
  return id;
}

const failedLogs = () => bed.logger.logs.filter((l) => l.msg === "scheduled request failed");

const failedLog = (sessionId: SessionId, kind: "launch" | "wake") => ({
  level: "warn",
  msg: "scheduled request failed",
  fields: { sessionId, kind, error: "TypeError" },
});

describe("a failed attempt keeps the request", () => {
  afterEach(async () => {
    await bed.pool.dispose();
    await bed.dispose();
  });

  test("Settings read fails once", async () => {
    bed = await createBed();
    await launchAfterOneFailure(failSettings(1));
  });

  test("Offer read fails once", async () => {
    bed = await createBed();
    const f = failable(bed.deps.pools.eligibleModels.bind(bed.deps.pools));
    bed.deps.pools.eligibleModels = f.call;
    f.fail(1);
    await launchAfterOneFailure(f);
  });

  test("Decided launch survives a failed read", async () => {
    bed = await createBed();
    const acquire = bed.deps.pools.slots.acquire.bind(bed.deps.pools.slots);
    let refused = false;
    bed.deps.pools.slots.acquire = async (r) => {
      if (refused) return acquire(r);
      refused = true;
      return err(domainError("no-free-slot" as const, "no free slot"));
    };
    const id = await openOk(bed, scoutRequest());
    await until(() => refused);
    const f = failSettings(1);
    await schedulerPass(bed);
    expect(f.calls()).toBe(1);
    await schedulerPass(bed);
    await until(async () => (await stateOf(bed, id)) === "idle");
    expect(bed.decider.requests).toHaveLength(1);
  });

  test("Wake survives a failed slot request", async () => {
    bed = await createBed();
    const id = await openIdle(bed, scoutRequest());
    const f = failable(bed.deps.pools.slots.acquire.bind(bed.deps.pools.slots));
    bed.deps.pools.slots.acquire = f.call;
    f.fail(1);
    await enqueueOk(bed, id, "signal", "work");
    await until(() => f.calls() >= 1);
    await schedulerPass(bed);
    await until(() => bed.port.delivered(id).length === 1);
    await schedulerPass(bed);
    expect(bed.port.delivered(id)).toHaveLength(1);
    expect(failedLogs()).toEqual([failedLog(id, "wake")]);
  });

  test("Wake survives a failure after its slot", async () => {
    bed = await createBed();
    const id = await openIdle(bed, scoutRequest());
    const f = failable(bed.deps.queue.list.bind(bed.deps.queue));
    bed.deps.queue.list = f.call;
    const { acquire, release } = bed.deps.pools.slots;
    let failed = false;
    bed.deps.pools.slots.acquire = async (r) => {
      const slot = await acquire(r);
      if (!failed) f.fail(1);
      failed = true;
      return slot;
    };
    const heldAfterRelease: number[] = [];
    bed.deps.pools.slots.release = (s) => {
      release(s);
      heldAfterRelease.push(bed.pools.slots.held().length);
    };
    await enqueueOk(bed, id, "signal", "work");
    await until(() => failedLogs().length === 1);
    expect(heldAfterRelease[0]).toBe(0);
    await schedulerPass(bed);
    await until(() => bed.port.delivered(id).length === 1);
    await schedulerPass(bed);
    expect(bed.port.delivered(id)).toHaveLength(1);
  });

  test("Lasting failure is tried once per run", async () => {
    bed = await createBed();
    const f = failSettings(Infinity);
    const id = await openOk(bed, scoutRequest());
    await schedulerPass(bed);
    const before = f.calls();
    const logged = failedLogs().length;
    await schedulerPass(bed);
    expect(f.calls()).toBe(before + 1);
    expect(failedLogs()).toHaveLength(logged + 1);
    expect(failedLogs().at(-1)).toEqual(failedLog(id, "launch"));
    expect(await stateOf(bed, id)).toBe("pending");
  });

  test("Stopped session is not tried again", async () => {
    bed = await createBed();
    const f = failSettings(Infinity);
    const id = await openOk(bed, scoutRequest());
    await schedulerPass(bed);
    const before = f.calls();
    expect((await bed.pool.close(id)).ok).toBe(true);
    await schedulerPass(bed);
    expect(f.calls()).toBe(before);
    expect(await stateOf(bed, id)).toBe("closed");
  });

  test("Failure after the slot ends the launch", async () => {
    bed = await createBed();
    const f = failable(bed.deps.mcp.planSession.bind(bed.deps.mcp));
    bed.deps.mcp.planSession = f.call;
    f.fail(1);
    const id = await openOk(bed, scoutRequest());
    await until(async () => (await stateOf(bed, id)) === "failed");
    await schedulerPass(bed);
    expect(f.calls()).toBe(1);
    expect(endedReasons(bed, id)).toEqual(["failed"]);
    expect(bed.pools.slots.held()).toEqual([]);
  });
});

describe("a failed attempt in the scheduler", () => {
  test("Failed request does not hold up the others", async () => {
    const clock = new ManualClock(new Date("2026-12-15T10:00:00Z"));
    const [broken, fine] = [idOf("session", "a"), idOf("session", "b")];
    const attempts: SessionId[] = [];
    const scheduler = createScheduler(
      clock,
      recordingLogger(),
      () => ({
        wake: async () => "dropped",
        launch: async (s) => {
          attempts.push(s);
          if (s === broken) throw new Error("unreadable");
          return "served";
        },
      }),
      async () => ({ tier: 1, priority: "normal", subjectStart: clock.now(), paused: false }),
    );
    scheduler.requestLaunch(broken);
    scheduler.requestLaunch(fine);
    await scheduler.run();
    expect(attempts).toEqual([broken, fine, broken]);
    await scheduler.run();
    expect(attempts).toEqual([broken, fine, broken, broken]);
  });
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `bun test packages/session-pool/tests/server/failed-attempt.test.ts`
Expected: 7 fail, 2 pass. "Stopped session is not tried again" and "Failure after the slot ends the launch" pass already; they guard behaviour that must stay.

- [ ] **Step 3: Change `serve` in `packages/session-pool/src/server/scheduler.ts`**

In the `catch`, bind the error, add `error: errorName(error)` to the fields of the warning `scheduled request failed`, and return `"waiting"` instead of `"dropped"`. Replace the JSDoc of `serve` with:

```ts
/** A server that throws keeps its request waiting; the warning carries the error name only. */
```

- [ ] **Step 4: Run the package tests**

Run: `bun test packages/session-pool`
Expected: 0 fail.

- [ ] **Step 5: Run the full check**

Run: `task fmt && task check`
Expected: exit code 0.

- [ ] **Step 6: Commit**

```bash
git add packages/session-pool/src/server/scheduler.ts packages/session-pool/tests/server/failed-attempt.test.ts
git commit -m "fix(session-pool): keep a waiting launch or wake when its attempt throws (#398)"
```

---

## Scenario → test

All in `packages/session-pool/tests/server/failed-attempt.test.ts`; each test has the name of its scenario.

- Settings read fails once → "Settings read fails once"
- Offer read fails once → "Offer read fails once"
- Decided launch survives a failed read → "Decided launch survives a failed read"
- Wake survives a failed slot request → "Wake survives a failed slot request"
- Wake survives a failure after its slot → "Wake survives a failure after its slot"
- Lasting failure is tried once per run → "Lasting failure is tried once per run"
- Failed request does not hold up the others → "Failed request does not hold up the others"
- Stopped session is not tried again → "Stopped session is not tried again"
- Failure after the slot ends the launch → "Failure after the slot ends the launch"
