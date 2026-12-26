import { afterEach, describe, expect, test } from "bun:test";
import { domainError, err, idOf, type SessionId } from "@livespec/contracts";
import { createBed, ORIGIN, PROJECT, type Bed } from "../testing/index.ts";
import {
  endedReasons,
  CHANGE,
  enqueueOk,
  implementerRequest,
  openIdle,
  openOk,
  restartBed,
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

async function bedOf(options: Parameters<typeof createBed>[0] = {}): Promise<Bed> {
  const bed = await createBed({ tier: "broad", ...options });
  beds.push(bed);
  return bed;
}

async function restart(first: Bed): Promise<Bed> {
  const next = await restartBed(first);
  beds.push(next);
  return next;
}

async function idleSession(): Promise<{ bed: Bed; id: SessionId }> {
  const bed = await bedOf();
  return { bed, id: await openIdle(bed, implementerRequest()) };
}

async function restOk(bed: Bed, id: SessionId): Promise<void> {
  expect(await bed.pool.rest(id)).toEqual({ ok: true, value: undefined });
}

const codeOf = (r: { ok: boolean; error?: { code: string } }) => r.error?.code;

describe("resting a session", () => {
  test("Rest and reattach", async () => {
    const { bed, id } = await idleSession();
    const before = await bed.repo.find(id);
    const token = bed.port.requestOf(id)?.mcpServers.find((s) => s.name === "livespec");
    const resumed: string[] = [];
    const resume = bed.port.resume.bind(bed.port);
    bed.port.resume = async (r) => {
      resumed.push(r.agentSessionId);
      return resume(r);
    };

    await restOk(bed, id);
    await settled();

    expect(await stateOf(bed, id)).toBe("resting");
    expect(await bed.port.state(id)).toEqual({ ok: true, value: "closed" });
    expect(endedReasons(bed, id)).toEqual([]);

    expect(await bed.pool.reattach(id)).toEqual({ ok: true, value: undefined });

    const after = await bed.repo.find(id);
    expect(resumed).toEqual([before?.agentSessionId ?? "missing"]);
    expect(after?.state).toBe("idle");
    expect(after?.model).toEqual(before?.model ?? null);
    expect(after?.effort).toBe(before?.effort ?? null);
    expect(bed.port.requestOf(id)?.mcpServers).not.toContainEqual(token);
  });

  test("The token of a resting session is revoked", async () => {
    const { bed, id } = await idleSession();
    const server = bed.port.requestOf(id)?.mcpServers.find((s) => s.name === "livespec");
    const token =
      server?.transport === "http" ? server.headers?.["Authorization"]?.slice(7) : undefined;
    expect(bed.tokens.resolve(token ?? "")?.sessionId).toBe(id);
    await restOk(bed, id);
    expect(bed.tokens.resolve(token ?? "")).toBeUndefined();
  });

  test("Restart leaves it resting", async () => {
    const { bed, id } = await idleSession();
    await restOk(bed, id);
    const next = await restart(bed);
    await next.pool.recover(ORIGIN);
    await settled();
    expect(next.port.requestOf(id)).toBeUndefined();
    expect(await stateOf(next, id)).toBe("resting");
  });

  test("Input waits for the reattach", async () => {
    const { bed, id } = await idleSession();
    await restOk(bed, id);
    await enqueueOk(bed, id, "instruction", "later");
    await settled();
    expect(bed.port.delivered(id)).toEqual([]);
    await bed.pool.reattach(id);
    await until(async () => (await stateOf(bed, id)) === "running");
    expect(bed.port.delivered(id).map((d) => d.text)).toEqual(["later"]);
  });

  test("Reattach fails", async () => {
    const { bed, id } = await idleSession();
    await restOk(bed, id);
    bed.port.resume = async () => err(domainError("unavailable", "agent says no"));
    expect(codeOf(await bed.pool.reattach(id))).toBe("unavailable");
    expect(await stateOf(bed, id)).toBe("failed");
    expect(endedReasons(bed, id)).toEqual(["failed"]);
  });

  test("A reattach that throws fails the session", async () => {
    const { bed, id } = await idleSession();
    await restOk(bed, id);
    const resume = bed.port.resume.bind(bed.port);
    bed.port.resume = async (r) => {
      await resume(r);
      throw Object.assign(new Error("/home/u/x"), { code: "EACCES" });
    };
    expect(codeOf(await bed.pool.reattach(id))).toBe("unavailable");
    expect(await stateOf(bed, id)).toBe("failed");
    expect(await bed.port.state(id)).toEqual({ ok: true, value: "closed" });
    expect(bed.logger.logs).toContainEqual({
      level: "warn",
      msg: "session reattach threw",
      fields: { sessionId: id, error: "Error", code: "EACCES" },
    });
    expect(JSON.stringify(bed.logger.logs)).not.toContain("/home/u");
  });

  test("Reattach without an origin leaves it resting", async () => {
    const { bed, id } = await idleSession();
    await restOk(bed, id);
    const next = await restart(bed);
    expect(codeOf(await next.pool.reattach(id))).toBe("unavailable");
    expect(await stateOf(next, id)).toBe("resting");
  });

  test("Stop during a reattach closes the session", async () => {
    const { bed, id } = await idleSession();
    await restOk(bed, id);
    bed.port.holdStarts();
    const reattaching = bed.pool.reattach(id);
    await until(() => bed.port.isStarting(id));
    await bed.pool.close(id);
    expect(codeOf(await reattaching)).toBe("unavailable");
    expect(await stateOf(bed, id)).toBe("closed");
    expect(endedReasons(bed, id)).toEqual(["closed"]);
  });

  test("A reattach that throws while a stop is requested leaves the session to the stop", async () => {
    const { bed, id } = await idleSession();
    await restOk(bed, id);
    let closing: Promise<unknown> | undefined;
    const setState = bed.repo.setState.bind(bed.repo);
    bed.repo.setState = async (s, state, patch) => {
      if (state !== "idle") return setState(s, state, patch);
      closing = bed.pool.close(id);
      throw new Error("store down");
    };
    expect(codeOf(await bed.pool.reattach(id))).toBe("unavailable");
    await closing;
    expect(await stateOf(bed, id)).toBe("closed");
    expect(endedReasons(bed, id)).toEqual(["closed"]);
    expect(await bed.port.state(id)).toEqual({ ok: true, value: "closed" });
  });

  test("Stopping a resting session publishes one session.ended", async () => {
    const { bed, id } = await idleSession();
    await restOk(bed, id);
    await bed.pool.close(id);
    await bed.pool.close(id);
    expect(await stateOf(bed, id)).toBe("closed");
    expect(endedReasons(bed, id)).toEqual(["closed"]);
  });

  test("A resting session takes no slot", async () => {
    const bed = await bedOf({ totalSessions: 1 });
    const first = await openIdle(bed, implementerRequest());
    await enqueueOk(bed, first, "instruction", "go");
    await until(async () => (await stateOf(bed, first)) === "running");
    bed.port.finishTurn(first);
    await until(async () => (await stateOf(bed, first)) === "idle");
    await restOk(bed, first);
    await openIdle(bed, implementerRequest({ taskId: "task-2" }));
  });

  test("A pending session is busy", async () => {
    const bed = await bedOf({ originSet: false });
    const id = await openOk(bed, implementerRequest());
    expect(codeOf(await bed.pool.rest(id))).toBe("session-busy");
    expect(await stateOf(bed, id)).toBe("pending");
  });

  test("A starting session is busy", async () => {
    const { bed, id } = await idleSession();
    await bed.repo.setState(id, "starting");
    expect(codeOf(await bed.pool.rest(id))).toBe("session-busy");
  });

  test("A running session is busy", async () => {
    const { bed, id } = await idleSession();
    await enqueueOk(bed, id, "instruction", "go");
    await until(async () => (await stateOf(bed, id)) === "running");
    expect(codeOf(await bed.pool.rest(id))).toBe("session-busy");
  });

  test("A session whose turn the pool has not stored yet is busy", async () => {
    const { bed, id } = await idleSession();
    const deliver = bed.port.deliver.bind(bed.port);
    const asked: ReturnType<typeof bed.pool.rest>[] = [];
    bed.port.deliver = async (s, input) => {
      asked.push(bed.pool.rest(s));
      return deliver(s, input);
    };
    await enqueueOk(bed, id, "instruction", "go");
    await until(() => asked.length === 1);
    expect(codeOf(await asked[0]!)).toBe("session-busy");
  });

  test("A closed or resting session rests as a no-op", async () => {
    const { bed, id } = await idleSession();
    await restOk(bed, id);
    await restOk(bed, id);
    await bed.pool.close(id);
    await restOk(bed, id);
    expect(await stateOf(bed, id)).toBe("closed");
  });

  test("Unknown and ended sessions cannot be reattached", async () => {
    const { bed, id } = await idleSession();
    const unknown = idOf("session", "unknown");
    expect(codeOf(await bed.pool.rest(unknown))).toBe("session-not-found");
    expect(codeOf(await bed.pool.reattach(unknown))).toBe("session-not-found");
    expect(await bed.pool.reattach(id)).toEqual({ ok: true, value: undefined });
    await bed.pool.close(id);
    expect(codeOf(await bed.pool.reattach(id))).toBe("unavailable");
  });
});

describe("a rest that cannot be completed", () => {
  const expectFailed = async (bed: Bed, id: SessionId) => {
    expect(await stateOf(bed, id)).toBe("failed");
    expect(endedReasons(bed, id)).toEqual(["failed"]);
    expect(await bed.port.state(id)).toEqual({ ok: true, value: "closed" });
  };

  test("A throwing close of the agent session fails the session", async () => {
    const { bed, id } = await idleSession();
    const close = bed.port.close.bind(bed.port);
    let calls = 0;
    bed.port.close = async (s) => {
      calls += 1;
      if (calls === 1) throw new Error("agent crashed");
      return close(s);
    };
    await expect(bed.pool.rest(id)).rejects.toThrow("agent crashed");
    await expectFailed(bed, id);
  });

  test("A resting state that cannot be stored fails the session", async () => {
    const { bed, id } = await idleSession();
    const setState = bed.repo.setState.bind(bed.repo);
    bed.repo.setState = async (s, state, patch) => {
      if (state === "resting") throw new Error("store down");
      return setState(s, state, patch);
    };
    await expect(bed.pool.rest(id)).rejects.toThrow("store down");
    await expectFailed(bed, id);
  });

  test("A store that takes no state at all is logged", async () => {
    const { bed, id } = await idleSession();
    bed.repo.setState = async () => {
      throw new TypeError("store down");
    };
    await expect(bed.pool.rest(id)).rejects.toThrow("store down");
    expect(bed.logger.logs).toContainEqual({
      level: "warn",
      msg: "broken session not ended",
      fields: { sessionId: id, error: "TypeError" },
    });
  });
});

describe("reattach beside the recovery", () => {
  test("A session reattached before the recovery lists it is resumed once", async () => {
    const { bed, id } = await idleSession();
    await restOk(bed, id);
    const next = await restart(bed);
    next.origin.set(ORIGIN);
    expect(await next.pool.reattach(id)).toEqual({ ok: true, value: undefined });
    await next.pool.recover(ORIGIN);
    expect(await stateOf(next, id)).toBe("idle");
    expect(endedReasons(next, id)).toEqual([]);
  });

  test("A session rested while the recovery runs is not resumed", async () => {
    const { bed, id } = await idleSession();
    const next = await restart(bed);
    const listByStates = next.repo.listByStates.bind(next.repo);
    next.repo.listByStates = async (states) => {
      const rows = await listByStates(states);
      await next.pool.rest(id);
      return rows;
    };
    await next.pool.recover(ORIGIN);
    expect(await stateOf(next, id)).toBe("resting");
    expect(next.port.requestOf(id)).toBeUndefined();
  });
});

describe("a rest followed at once by a reattach", () => {
  test("The exit of the rested agent does not fail the reattached session", async () => {
    const { bed, id } = await idleSession();
    const resting = bed.pool.rest(id);
    const reattaching = bed.pool.reattach(id);
    await Promise.all([resting, reattaching]);
    await settled();
    expect(await stateOf(bed, id)).toBe("idle");
    expect(endedReasons(bed, id)).toEqual([]);
  });
});

/** The states published for `id` from now on. */
function statesOf(bed: Bed, id: SessionId): readonly string[] {
  const states: string[] = [];
  bed.bus.subscribe("session.state-changed", ({ payload }) => {
    if (payload.sessionId === id && "changeId" in payload && payload.changeId === CHANGE) {
      states.push(payload.state);
    }
  });
  return states;
}

describe("what readers see of a resting session", () => {
  test("a rest and a reattach publish the state", async () => {
    const { bed, id } = await idleSession();
    const states = statesOf(bed, id);
    await restOk(bed, id);
    expect(states).toEqual(["resting"]);
    await bed.pool.reattach(id);
    expect(states).toEqual(["resting", "idle"]);
  });

  test("a failed reattach publishes failed", async () => {
    const { bed, id } = await idleSession();
    await restOk(bed, id);
    const states = statesOf(bed, id);
    bed.port.resume = async () => err(domainError("unavailable", "agent says no"));
    await bed.pool.reattach(id);
    expect(states).toEqual(["failed"]);
  });

  test("the effort set for a fix round publishes the unchanged state", async () => {
    const bed = await bedOf();
    const id = await openIdle(bed, implementerRequest({ pin: { effort: "medium" } }));
    const states = statesOf(bed, id);
    expect(await bed.pool.setFixRoundEffort(id, 5)).toEqual({ ok: true, value: undefined });
    expect((await bed.repo.find(id))?.effort).toBe("xhigh");
    expect(states).toEqual(["idle"]);
  });

  test("interrupting a resting session changes nothing", async () => {
    const { bed, id } = await idleSession();
    await restOk(bed, id);
    const states = statesOf(bed, id);
    expect(await bed.pool.interrupt(id)).toEqual({ ok: true, value: undefined });
    expect(states).toEqual([]);
    expect(await bed.pool.session(id)).toMatchObject({ state: "resting", held: false });
  });

  test("an Input stored through the queue waits for the reattach", async () => {
    const { bed, id } = await idleSession();
    await restOk(bed, id);
    const input = { projectId: PROJECT, sessionId: id, idempotencyKey: "k" } as const;
    await bed.queue.enqueue({ ...input, class: "instruction", text: "later" });
    await settled();
    expect(await stateOf(bed, id)).toBe("resting");
    await bed.pool.reattach(id);
    await until(async () => (await stateOf(bed, id)) === "running");
    expect(bed.port.delivered(id).map((d) => d.text)).toEqual(["later"]);
  });

  test("a reattached session keeps its secrets and paths out of its rows", async () => {
    const bed = await bedOf({
      paths: { realpathOfDeepestExisting: async (path) => `/private${path}` },
    });
    bed.mcp.plan = {
      ...bed.mcp.plan,
      mcpServers: [
        { transport: "stdio", name: "db", command: "db", args: [], env: { T: "s3cret-value" } },
      ],
    };
    const id = await openIdle(bed, implementerRequest());
    await restOk(bed, id);
    await bed.pool.reattach(id);
    const update = { kind: "tool-call", name: "Edit", status: "completed" } as const;
    const diffs = [{ path: "/private/work/a.ts", newText: "x" }];
    bed.port.emit(id, { ...update, diffs, output: "s3cret-value" });
    await until(async () => (await bed.pool.activity(id, { after: 0, limit: 9 })).length === 1);
    expect(await bed.pool.activityDetail(id, 1)).toMatchObject({
      diffs: [{ path: "a.ts" }],
      output: { text: "[redacted]" },
    });
  });

  test("asking whether a session is quiet does not end its wait", async () => {
    const { bed, id } = await idleSession();
    await restOk(bed, id);
    await enqueueOk(bed, id, "instruction", "later");
    await bed.repo.setHold(id, 0);
    expect(await bed.pool.isQuiet(id)).toBe(false);
    expect((await bed.repo.find(id))?.holdAfter).toBe(0);
  });
});
