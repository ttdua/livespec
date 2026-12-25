import { afterEach, describe, expect, test } from "bun:test";
import { domainError, err, idOf, type SessionId } from "@livespec/contracts";
import { createBed, modelRef, type Bed } from "../testing/index.ts";
import {
  enqueueOk,
  implementerRequest,
  openIdle,
  openOk,
  scoutRequest,
  settled,
  stateOf,
  until,
  USAGE,
} from "../testing/support.ts";

let bed: Bed;
afterEach(async () => {
  await bed.pool.dispose();
  await bed.dispose();
});

async function runningSession(): Promise<SessionId> {
  bed = await createBed({ tier: "broad" });
  const id = await openIdle(bed, implementerRequest());
  await enqueueOk(bed, id, "instruction", "go");
  await until(async () => (await stateOf(bed, id)) === "running");
  return id;
}

async function finishTurn(id: SessionId): Promise<void> {
  bed.port.finishTurn(id, USAGE);
  await until(async () => (await stateOf(bed, id)) === "idle");
  await settled();
}

const reviewer = () =>
  scoutRequest({ role: "reviewer", work: { kind: "reviewer", persona: "security" } });

describe("turn end listeners", () => {
  test("Listener may use the session", async () => {
    const id = await runningSession();
    const calls: SessionId[] = [];
    let enqueued: Promise<unknown> | undefined;
    bed.pool.onTurnEnded((s) => {
      calls.push(s);
      enqueued ??= enqueueOk(bed, s, "instruction", "next");
    });
    bed.port.finishTurn(id);
    await until(() => bed.port.delivered(id).length === 2);
    await enqueued;
    await until(async () => (await stateOf(bed, id)) === "running");
    expect(calls).toEqual([id]);
  });

  test("A listener sees the session idle with its usage recorded", async () => {
    const id = await runningSession();
    const seen: Promise<unknown>[] = [];
    bed.pool.onTurnEnded((s) => {
      seen.push(bed.repo.find(s).then((r) => r?.state));
      seen.push(bed.usage.list({}).then((r) => r.length));
    });
    await finishTurn(id);
    expect(await Promise.all(seen)).toEqual(["idle", 1]);
  });

  test("A throwing listener does not affect the session or the others", async () => {
    const id = await runningSession();
    const calls: SessionId[] = [];
    bed.pool.onTurnEnded(() => {
      throw new TypeError("listener bug");
    });
    bed.pool.onTurnEnded((s) => void calls.push(s));
    await finishTurn(id);
    expect(calls).toEqual([id]);
    expect(await stateOf(bed, id)).toBe("idle");
    expect(bed.logger.logs).toContainEqual({
      level: "warn",
      msg: "pool listener failed",
      fields: { sessionId: id, error: "TypeError" },
    });
  });

  test("A rejecting async listener is logged", async () => {
    const id = await runningSession();
    const rejecting = (): unknown => Promise.reject(new RangeError("listener bug"));
    bed.pool.onTurnEnded(rejecting);
    await finishTurn(id);
    expect(await stateOf(bed, id)).toBe("idle");
    expect(bed.logger.logs).toContainEqual({
      level: "warn",
      msg: "pool listener failed",
      fields: { sessionId: id, error: "RangeError" },
    });
  });

  test("An unsubscribed listener is not called", async () => {
    const id = await runningSession();
    const calls: SessionId[] = [];
    const stop = bed.pool.onTurnEnded((s) => void calls.push(s));
    stop();
    await finishTurn(id);
    expect(calls).toEqual([]);
  });
});

type Blocked = [SessionId, string];

function blockedCalls(): Blocked[] {
  const calls: Blocked[] = [];
  bed.pool.onLaunchBlocked((s, reason) => void calls.push([s, reason]));
  return calls;
}

/** Counts the launch attempts that read the eligible candidates. */
function candidateReads(): { count: number } {
  const reads = { count: 0 };
  const eligibleModels = bed.pools.eligibleModels.bind(bed.pools);
  bed.deps.pools.eligibleModels = async (q) => {
    reads.count += 1;
    return eligibleModels(q);
  };
  return reads;
}

/** A running turn that holds the only slot of `modelId`. */
async function busyOn(modelId: string): Promise<SessionId> {
  const pin = { model: modelRef(modelId), effort: "high" } as const;
  const id = await openIdle(bed, implementerRequest({ pin, taskId: "task-busy" }));
  await enqueueOk(bed, id, "instruction", "go");
  await until(async () => (await stateOf(bed, id)) === "running");
  return id;
}

describe("launch blocked listeners", () => {
  test("No model for the role", async () => {
    bed = await createBed({ agents: [{ id: "goose", command: "goose" }], tier: "broad" });
    const reads = candidateReads();
    const calls = blockedCalls();
    const id = await openOk(bed, reviewer());
    await until(() => reads.count === 1);
    await openOk(bed, { ...reviewer(), taskId: "task-2" });
    await until(() => reads.count >= 3);
    await settled();
    expect(calls.filter(([s]) => s === id)).toEqual([[id, "no-model"]]);
    expect(await stateOf(bed, id)).toBe("pending");
  });

  test("No working sandbox blocks a read-only launch", async () => {
    bed = await createBed({ tier: "broad" });
    bed.sandbox.result = { ok: false, reason: "bwrap is not installed" };
    const calls = blockedCalls();
    const id = await openOk(bed, reviewer());
    await until(() => calls.length > 0);
    expect(calls).toEqual([[id, "no-sandbox"]]);
    expect(await stateOf(bed, id)).toBe("pending");
  });

  test("Eligible models that cannot be used", async () => {
    bed = await createBed({ tier: "frontier", settings: { frontier: true } });
    const reads = candidateReads();
    const calls = blockedCalls();
    const id = await openOk(bed, implementerRequest());
    await until(() => calls.length > 0);
    await openOk(bed, implementerRequest({ taskId: "task-2" }));
    await until(() => reads.count >= 3);
    await settled();
    expect(calls.filter(([s]) => s === id)).toEqual([[id, "no-model"]]);
    expect(await stateOf(bed, id)).toBe("pending");
  });

  test("Unusable while another model is busy", async () => {
    bed = await createBed({
      models: [{ id: "model-a" }, { id: "model-b", sessionLimit: 1 }],
      tier: "frontier",
      settings: { frontier: true },
    });
    const reads = candidateReads();
    const calls = blockedCalls();
    const busy = await busyOn("model-b");
    const before = reads.count;
    const id = await openOk(bed, implementerRequest());
    await until(() => reads.count > before);
    await settled();
    expect(calls).toEqual([]);
    expect(await stateOf(bed, id)).toBe("pending");
    bed.port.finishTurn(busy);
    await until(() => calls.length > 0);
    expect(calls).toEqual([[id, "no-model"]]);
    expect(await stateOf(bed, id)).toBe("pending");
  });

  test("A busy model outside the round four offer does not hold the report back", async () => {
    bed = await createBed({
      models: [
        { id: "model-broad", tier: "broad", sessionLimit: 1 },
        { id: "model-deep", tier: "deep" },
      ],
      sessionRules: () => err(domainError("no-candidate", "none")),
    });
    const calls = blockedCalls();
    await busyOn("model-broad");
    bed.decider.stallNext("session");
    const work = {
      kind: "implementer",
      difficulty: "medium",
      tags: [],
      files: [],
      fixRound: 4,
      previousTier: "broad",
    } as const;
    const id = await openOk(bed, implementerRequest({ work }));
    await until(() => calls.length > 0);
    expect(calls).toEqual([[id, "no-model"]]);
  });

  test("Full slots are not a block", async () => {
    bed = await createBed({ totalSessions: 1, tier: "broad" });
    const reads = candidateReads();
    const calls = blockedCalls();
    const first = await openIdle(bed, implementerRequest());
    await enqueueOk(bed, first, "instruction", "go");
    await until(async () => (await stateOf(bed, first)) === "running");
    const second = await openOk(bed, implementerRequest({ taskId: "task-2" }));
    await until(() => reads.count >= 2);
    await settled();
    expect(await stateOf(bed, second)).toBe("pending");
    expect(calls).toEqual([]);
  });

  test("No model while the pool is busy", async () => {
    bed = await createBed({ agents: [{ id: "goose", command: "goose" }], tier: "broad" });
    const calls = blockedCalls();
    const writer = await openIdle(bed, implementerRequest());
    await enqueueOk(bed, writer, "instruction", "go");
    await until(async () => (await stateOf(bed, writer)) === "running");
    const id = await openOk(bed, reviewer());
    await until(() => calls.length > 0);
    expect(calls).toEqual([[id, "no-model"]]);
    expect(await stateOf(bed, writer)).toBe("running");
  });

  test("A slot taken while the candidates are read is not a block", async () => {
    bed = await createBed({ totalSessions: 1, tier: "broad" });
    const calls = blockedCalls();
    const candidates = bed.pools.candidates.bind(bed.pools);
    let reads = 0;
    bed.deps.pools.candidates = async (q) => {
      reads += 1;
      await bed.pools.slots.acquire({
        sessionId: idOf("session", "other"),
        model: modelRef("model-a"),
        role: "implementer",
        purpose: "work",
      });
      return candidates(q);
    };
    const id = await openOk(bed, implementerRequest());
    await until(() => reads > 0);
    await settled();
    expect(calls).toEqual([]);
    expect(await stateOf(bed, id)).toBe("pending");
  });

  test("Waiting for the origin is not a block", async () => {
    bed = await createBed({ originSet: false, agents: [{ id: "goose", command: "goose" }] });
    const calls = blockedCalls();
    await openOk(bed, reviewer());
    await settled();
    expect(calls).toEqual([]);
  });
});

describe("quiet session", () => {
  test("A session is not quiet from a queued Input until its turn has ended", async () => {
    bed = await createBed({ tier: "broad" });
    const id = await openIdle(bed, implementerRequest());
    expect(await bed.pool.isQuiet(id)).toBe(true);
    const asked: Promise<boolean>[] = [];
    const deliver = bed.port.deliver.bind(bed.port);
    bed.port.deliver = async (s, input) => {
      asked.push(bed.pool.isQuiet(s));
      return deliver(s, input);
    };
    await enqueueOk(bed, id, "instruction", "go");
    asked.push(bed.pool.isQuiet(id));
    await until(async () => (await stateOf(bed, id)) === "running");
    asked.push(bed.pool.isQuiet(id));
    expect(await Promise.all(asked)).toEqual([false, false, false]);
    await finishTurn(id);
    expect(await bed.pool.isQuiet(id)).toBe(true);
  });

  test("A queued notice leaves a session quiet, a queued instruction does not", async () => {
    bed = await createBed({ tier: "broad" });
    const id = await openIdle(bed, implementerRequest());
    await bed.pool.rest(id);
    await enqueueOk(bed, id, "notice", "fyi");
    expect(await bed.pool.isQuiet(id)).toBe(true);
    await enqueueOk(bed, id, "instruction", "go");
    expect(await bed.pool.isQuiet(id)).toBe(false);
  });

  test("A pending session is not quiet", async () => {
    bed = await createBed({ originSet: false });
    const id = await openOk(bed, implementerRequest());
    expect(await bed.pool.isQuiet(id)).toBe(false);
  });
});
