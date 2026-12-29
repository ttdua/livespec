import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { idOf, type SessionId } from "@livespec/contracts";
import { createBed, modelRef, ORIGIN, type Bed, type BedOptions } from "../testing/index.ts";
import {
  CHANGE,
  endedReasons,
  enqueueOk,
  implementerRequest,
  mainRequest,
  openIdle,
  openOk,
  replaceOk,
  restartBed,
  schedulerPass,
  scoutRequest,
  SHAPING,
  shapingRequest,
  stateOf,
  tokenOf,
  until,
} from "../testing/support.ts";

const beds: Bed[] = [];
afterEach(async () => {
  for (const b of beds.splice(0).toReversed()) {
    await b.pool.dispose();
    await b.dispose();
  }
});

async function newBed(options: BedOptions = {}): Promise<Bed> {
  const bed = await createBed({ tier: "deep", ...options });
  beds.push(bed);
  return bed;
}

/** A bed whose work is open until `close` is called. */
async function closableBed(options: BedOptions = {}): Promise<{ bed: Bed; close(): void }> {
  let open = true;
  const bed = await newBed({ ...options, openWork: async () => open });
  return { bed, close: () => void (open = false) };
}

/** Restarts on the same store and recovers; `resumed` counts the agent sessions asked for. */
async function recoverWith(first: Bed, openWork: NonNullable<BedOptions["openWork"]>) {
  const bed = await restartBed(first, { openWork });
  beds.push(bed);
  const resume = spyOn(bed.port, "resume");
  const create = spyOn(bed.port, "create");
  await bed.pool.recover(ORIGIN);
  await schedulerPass(bed);
  return { bed, started: () => resume.mock.calls.length + create.mock.calls.length };
}

const closedWork = async () => false;
const unreadable = async (): Promise<never> => {
  throw new TypeError("secret text");
};
const warnings = (bed: Bed) => bed.logger.logs.filter((l) => l.msg === "open work not read");

describe("No session for closed work", () => {
  test("Replacing for a closed change", async () => {
    const { bed, close } = await closableBed();
    const main = await openIdle(bed, mainRequest());
    close();
    const replaced = await bed.pool.replace(main);
    expect(!replaced.ok && replaced.error.code).toBe("work-closed");
    expect(await bed.pool.listSessions({ changeId: CHANGE })).toHaveLength(1);
    expect(await stateOf(bed, main)).toBe("idle");
  });

  test("Opening for closed work stores no session", async () => {
    const asked: unknown[] = [];
    const bed = await newBed({
      openWork: async (work) => {
        asked.push(work);
        return false;
      },
    });
    for (const request of [mainRequest(), scoutRequest()]) {
      const opened = await bed.pool.open(request);
      expect(!opened.ok && opened.error.code).toBe("work-closed");
    }
    expect(await bed.pool.listSessions({ changeId: CHANGE })).toEqual([]);
    const subject = { kind: "change", id: CHANGE };
    expect(asked).toEqual([
      { subject, taskId: "change:change-1" },
      { subject, taskId: "task-1" },
    ]);
  });

  test("Opening again answers the stored session of closed work", async () => {
    const { bed, close } = await closableBed({ originSet: false });
    const main = await openOk(bed, mainRequest());
    const scout = await openOk(bed, scoutRequest());
    close();
    expect(await openOk(bed, mainRequest())).toBe(main);
    expect(await openOk(bed, scoutRequest({ id: scout }))).toBe(scout);
  });

  test("Unreadable answer", async () => {
    let readable = true;
    const bed = await newBed({
      tier: "basic",
      originSet: false,
      openWork: async () => (readable ? true : unreadable()),
    });
    const id = await openOk(bed, scoutRequest());
    readable = false;
    bed.origin.set(ORIGIN);
    await until(async () => (await stateOf(bed, id)) === "idle");
    expect(warnings(bed)).toEqual([
      {
        level: "warn",
        msg: "open work not read",
        fields: { sessionId: id, error: "TypeError" },
      },
    ]);
  });

  test("An unreadable answer is warned about once per waiting session", async () => {
    const bed = await newBed({ originSet: false, openWork: unreadable });
    const id = await openOk(bed, scoutRequest());
    await schedulerPass(bed);
    await schedulerPass(bed);
    expect(await stateOf(bed, id)).toBe("pending");
    expect(warnings(bed).map((w) => w.fields?.sessionId)).toEqual([id]);
  });

  test("An unreadable answer does not stop a replacement", async () => {
    let readable = true;
    const bed = await newBed({ openWork: async () => (readable ? true : unreadable()) });
    const main = await openIdle(bed, mainRequest());
    readable = false;
    const next = await replaceOk(bed, main);
    await until(async () => (await stateOf(bed, next)) === "running");
  });
});

describe("Stored sessions of closed work", () => {
  test("Closed change at a restart", async () => {
    const first = await newBed();
    const main = await openIdle(first, mainRequest());
    await enqueueOk(first, main, "instruction", "go");
    await until(async () => (await stateOf(first, main)) === "running");
    const { bed, started } = await recoverWith(first, closedWork);
    expect(await stateOf(bed, main)).toBe("closed");
    expect(endedReasons(bed, main)).toEqual(["closed"]);
    expect(started()).toBe(0);
    expect((await bed.queue.list({ sessionId: main })).map((i) => i.text)).toEqual(["go"]);
  });

  test("Approved Shaping at a restart", async () => {
    const first = await newBed({
      models: [
        { id: "model-a", tier: "deep" },
        { id: "model-b", tier: "basic" },
      ],
    });
    const subject = { kind: "shaping", id: SHAPING } as const;
    const ids: SessionId[] = [
      await openIdle(first, shapingRequest()),
      await openIdle(first, scoutRequest({ subject, taskId: "scout-1" })),
    ];
    const other = await openIdle(first, scoutRequest());
    const { bed, started } = await recoverWith(first, async (w) => w.subject.kind === "change");
    for (const id of ids) expect(await stateOf(bed, id)).toBe("closed");
    expect(await stateOf(bed, other)).toBe("idle");
    expect(started()).toBe(1);
  });

  test("Subject closed while a launch waits", async () => {
    const { bed, close } = await closableBed({ tier: "basic", totalSessions: 1 });
    const other = idOf("session", "s-holding");
    const holding = await bed.pools.slots.acquire({
      sessionId: other,
      model: modelRef("model-a"),
      role: "scout",
      purpose: "work",
    });
    expect(holding.ok).toBe(true);
    const create = spyOn(bed.port, "create");
    const id = await openOk(bed, scoutRequest());
    await schedulerPass(bed);
    expect(await stateOf(bed, id)).toBe("pending");
    close();
    bed.pools.slots.release(other);
    await schedulerPass(bed);
    expect(await stateOf(bed, id)).toBe("closed");
    expect(endedReasons(bed, id)).toEqual(["closed"]);
    expect(create).not.toHaveBeenCalled();
  });

  for (const state of ["pending", "starting", "resting"] as const) {
    test(`A ${state} session of closed work is closed at a restart`, async () => {
      const first = await newBed({ tier: "broad" });
      const id = await openIdle(first, implementerRequest());
      const token = tokenOf(first, id);
      await first.repo.setState(id, state);
      const { bed, started } = await recoverWith(first, closedWork);
      expect(await stateOf(bed, id)).toBe("closed");
      expect(endedReasons(bed, id)).toEqual(["closed"]);
      expect(started()).toBe(0);
      expect(bed.tokens.resolve(token)).toBeUndefined();
      expect(await bed.pool.listSessions({ changeId: CHANGE })).toHaveLength(1);
    });
  }

  test("A resting session of open work stays resting", async () => {
    const first = await newBed({ tier: "broad" });
    const id = await openIdle(first, implementerRequest());
    expect((await first.pool.rest(id)).ok).toBe(true);
    const { bed } = await recoverWith(first, async () => true);
    expect(await stateOf(bed, id)).toBe("resting");
  });
});
