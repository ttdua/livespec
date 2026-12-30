import { afterEach, describe, expect, test } from "bun:test";
import { domainError, err, type SessionId } from "@livespec/contracts";
import { AGENT, createBed, ORIGIN, type Bed } from "../testing/index.ts";
import {
  enqueueOk,
  mainRequest,
  openIdle,
  openOk,
  replaceOk,
  scoutRequest,
  settled,
  stateOf,
  until,
} from "../testing/support.ts";

const beds: Bed[] = [];
afterEach(async () => {
  for (const b of beds.splice(0).toReversed()) {
    await b.pool.dispose();
    await b.dispose();
  }
});

async function newBed(...a: Parameters<typeof createBed>): Promise<Bed> {
  const bed = await createBed(...a);
  beds.push(bed);
  return bed;
}

const endsOf = (bed: Bed, id: SessionId) =>
  bed.bus.published.flatMap((e) =>
    e.type === "session.ended" && e.payload.sessionId === id ? [e.payload.reason] : [],
  );
const removalsOf = (bed: Bed, id: SessionId) =>
  bed.scratch.calls.filter((c) => c.method === "remove" && c.id === id).length;

/** Records the bearer tokens of the sessions the port is asked to create. */
function createdTokens(bed: Bed): string[] {
  const tokens: string[] = [];
  const create = bed.port.create.bind(bed.port);
  bed.port.create = (req) => {
    const server = req.mcpServers.find((s) => s.name === "livespec");
    if (server?.transport === "http") {
      tokens.push(server.headers?.["Authorization"]?.replace("Bearer ", "") ?? "");
    }
    return create(req);
  };
  return tokens;
}

/** A session whose launch waits for an agent that never answers. */
async function silentLaunch() {
  const bed = await newBed();
  const tokens = createdTokens(bed);
  bed.port.holdStarts();
  const id = await openOk(bed, scoutRequest());
  await until(() => bed.port.isStarting(id));
  return { bed, id, tokens };
}

/** A restarted pool whose recovery waits for an agent that never answers. */
async function silentResume() {
  const first = await newBed();
  const id = await openIdle(first, scoutRequest());
  await first.pool.dispose();
  await first.port.close(id);
  const bed = await newBed({ continueFrom: first.shared, originSet: false });
  bed.port.holdStarts();
  const recovering = bed.pool.recover(ORIGIN);
  await until(() => bed.port.isStarting(id));
  return { bed, id, recovering };
}

/** A launch held after its place is ready and before the agent is created. */
async function heldBeforeCreate() {
  const bed = await newBed();
  bed.port.holdStarts();
  const reached = Promise.withResolvers<void>();
  const gate = Promise.withResolvers<void>();
  const prepare = bed.skills.prepareSession.bind(bed.skills);
  bed.skills.prepareSession = async (req) => {
    reached.resolve();
    await gate.promise;
    return prepare(req);
  };
  const id = await openOk(bed, scoutRequest());
  await reached.promise;
  return { bed, id, release: gate.resolve };
}

describe("an agent that is silent while it is created", () => {
  test("Stop ends the session as closed", async () => {
    const { bed, id, tokens } = await silentLaunch();
    expect((await bed.pool.close(id)).ok).toBe(true);
    expect(await stateOf(bed, id)).toBe("closed");
    expect(endsOf(bed, id)).toEqual(["closed"]);
    expect(removalsOf(bed, id)).toBe(1);
    expect(bed.deps.pools.slots.held()).toHaveLength(0);
    expect(tokens).toHaveLength(1);
    expect(bed.tokens.resolve(tokens[0] ?? "")).toBeUndefined();
    expect(bed.logger.logs.filter((l) => l.level === "warn")).toEqual([]);
  });

  test("Stop ends the session as closed when the pending create throws", async () => {
    const bed = await newBed();
    bed.port.holdStarts();
    const create = bed.port.create.bind(bed.port);
    bed.port.create = async (req) => {
      const created = await create(req);
      if (!created.ok) throw new Error("scripted failure");
      return created;
    };
    const id = await openOk(bed, scoutRequest());
    await until(() => bed.port.isStarting(id));
    await bed.pool.close(id);
    expect(await stateOf(bed, id)).toBe("closed");
    expect(endsOf(bed, id)).toEqual(["closed"]);
  });

  test("Stop still ends the session when the port cannot close the start", async () => {
    const bed = await newBed();
    const release = bed.port.holdStarts();
    const id = await openOk(bed, scoutRequest());
    await until(() => bed.port.isStarting(id));
    const close = bed.port.close.bind(bed.port);
    bed.port.close = async () => {
      bed.port.close = close;
      throw new Error("scripted failure");
    };
    const stopped = bed.pool.close(id);
    release();
    expect((await stopped).ok).toBe(true);
    expect(await stateOf(bed, id)).toBe("closed");
    expect(await bed.port.state(id)).toEqual({ ok: true, value: "closed" });
    expect(endsOf(bed, id)).toEqual(["closed"]);
  });

  test("Replace does not wait for the agent", async () => {
    const bed = await newBed({ tier: "deep" });
    const release = bed.port.holdStarts();
    const id = await openOk(bed, mainRequest());
    await until(() => bed.port.isStarting(id));
    const next = await replaceOk(bed, id);
    expect(await stateOf(bed, id)).toBe("closed");
    release();
    // The handoff reaches the successor, so its launch went through.
    await until(() => bed.port.delivered(next).length === 1);
  });

  test("Dispose settles and keeps the session starting", async () => {
    const { bed, id } = await silentLaunch();
    await bed.pool.dispose();
    expect(bed.port.isStarting(id)).toBe(false);
    expect(await stateOf(bed, id)).toBe("starting");
    expect(endsOf(bed, id)).toEqual([]);
    expect(removalsOf(bed, id)).toBe(0);
  });
});

describe("a stop or dispose just before the agent is created", () => {
  test("Stop creates no agent", async () => {
    const { bed, id, release } = await heldBeforeCreate();
    const stopped = bed.pool.close(id);
    release();
    await stopped;
    expect(await stateOf(bed, id)).toBe("closed");
    expect(endsOf(bed, id)).toEqual(["closed"]);
    expect(bed.deps.pools.slots.held()).toHaveLength(0);
  });

  test("Dispose creates no agent", async () => {
    const { bed, id, release } = await heldBeforeCreate();
    const disposed = bed.pool.dispose();
    release();
    await disposed;
    expect(await stateOf(bed, id)).toBe("starting");
  });
});

describe("an agent that is silent while it is resumed", () => {
  test("Stop ends the session as closed", async () => {
    const { bed, id, recovering } = await silentResume();
    expect((await bed.pool.close(id)).ok).toBe(true);
    await recovering;
    expect(await stateOf(bed, id)).toBe("closed");
    expect(endsOf(bed, id)).toEqual(["closed"]);
    expect(removalsOf(bed, id)).toBe(1);
  });

  test("Dispose settles and the next start resumes the session", async () => {
    const { bed, id, recovering } = await silentResume();
    await bed.pool.dispose();
    await recovering;
    expect(await stateOf(bed, id)).toBe("idle");
    expect(endsOf(bed, id)).toEqual([]);
    bed.port.holdStarts()();
    const next = await newBed({ continueFrom: bed.shared, originSet: false });
    await next.pool.recover(ORIGIN);
    expect(await stateOf(next, id)).toBe("idle");
    expect(await next.port.state(id)).toEqual({ ok: true, value: "idle" });
  });
});

const LIMIT_MS = 120_000;

const limitWarnings = (bed: Bed) =>
  bed.logger.logs.filter((l) => l.level === "warn" && l.fields?.["limitMs"] !== undefined);

describe("agent start limit", () => {
  test("Silent launch", async () => {
    const bed = await newBed({ totalSessions: 1 });
    const tokens = createdTokens(bed);
    const release = bed.port.holdStarts();
    const id = await openOk(bed, scoutRequest());
    await until(() => bed.port.isStarting(id));
    bed.timers.tick(LIMIT_MS - 1);
    await settled();
    expect(await stateOf(bed, id)).toBe("starting");
    bed.timers.tick(1);
    await until(async () => (await stateOf(bed, id)) === "failed");
    expect(bed.port.isStarting(id)).toBe(false);
    expect(endsOf(bed, id)).toEqual(["failed"]);
    expect(limitWarnings(bed).map((l) => l.fields)).toEqual([
      { sessionId: id, agentId: AGENT, limitMs: LIMIT_MS },
    ]);
    expect(tokens).toHaveLength(1);
    expect(bed.tokens.resolve(tokens[0] ?? "")).toBeUndefined();
    release();
    await openIdle(bed, scoutRequest({ taskId: "task-2" }));
  });

  test("Silent resume", async () => {
    const first = await newBed();
    const id = await openIdle(first, scoutRequest());
    await first.pool.dispose();
    await first.port.close(id);
    const bed = await newBed({ continueFrom: first.shared, originSet: false });
    bed.port.holdStarts();
    const input = await enqueueOk(bed, id, "instruction", "kept");
    const recovering = bed.pool.recover(ORIGIN);
    await until(() => bed.port.isStarting(id));
    bed.timers.tick(LIMIT_MS);
    await recovering;
    await bed.pool.recovered();
    expect(await stateOf(bed, id)).toBe("failed");
    const kept = await bed.queue.get(input.id);
    expect(kept.ok && kept.value.state).toBe("queued");
    expect(limitWarnings(bed)).toHaveLength(1);
  });

  test("Start within the limit", async () => {
    const bed = await newBed();
    const before = bed.timers.pending();
    const release = bed.port.holdStarts();
    const id = await openOk(bed, scoutRequest());
    await until(() => bed.port.isStarting(id));
    bed.timers.tick(LIMIT_MS - 1000);
    release();
    await until(async () => (await stateOf(bed, id)) === "idle");
    bed.timers.tick(10_000);
    await settled();
    expect(await stateOf(bed, id)).toBe("idle");
    expect(bed.timers.pending()).toBe(before);
    expect(limitWarnings(bed)).toEqual([]);
  });

  test("Answer after the limit", async () => {
    const bed = await newBed();
    const release = bed.port.holdStarts();
    const id = await openOk(bed, scoutRequest());
    await until(() => bed.port.isStarting(id));
    const close = bed.port.close.bind(bed.port);
    bed.port.close = async () => {
      bed.port.close = close;
      return { ok: true, value: undefined };
    };
    bed.timers.tick(LIMIT_MS);
    await until(async () => (await stateOf(bed, id)) === "failed");
    release();
    await until(async () => {
      const state = await bed.port.state(id);
      return state.ok && state.value === "closed";
    });
    expect(await stateOf(bed, id)).toBe("failed");
  });

  test("A late start whose close is refused is logged by code", async () => {
    const bed = await newBed();
    const release = bed.port.holdStarts();
    const id = await openOk(bed, scoutRequest());
    await until(() => bed.port.isStarting(id));
    let closes = 0;
    bed.port.close = async () => {
      closes += 1;
      return closes === 1
        ? { ok: true, value: undefined }
        : err(domainError("failed", "secret path"));
    };
    bed.timers.tick(LIMIT_MS);
    await until(async () => (await stateOf(bed, id)) === "failed");
    release();
    await until(() => bed.logger.logs.some((l) => l.msg === "late agent start not closed"));
    expect(bed.logger.logs).toContainEqual({
      level: "warn",
      msg: "late agent start not closed",
      fields: { sessionId: id, code: "failed" },
    });
  });

  test("Disposing during a start leaves no timer", async () => {
    const { bed, id } = await silentLaunch();
    await bed.pool.dispose();
    expect(await stateOf(bed, id)).toBe("starting");
    expect(bed.timers.pending()).toBe(0);
  });
});
