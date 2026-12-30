import { afterEach, describe, expect, test } from "bun:test";
import { domainError, err, idOf, type SessionId } from "@livespec/contracts";
import { ScriptedAgentSession } from "@livespec/contracts/fakes";
import { createBed, modelRef, ORIGIN, PROJECT, type Bed } from "../testing/index.ts";
import {
  CHANGE,
  endedReasons,
  enqueueOk,
  mainRequest,
  openIdle,
  openOk,
  replaceOk,
  scoutRequest,
  shapingRequest,
  settled,
  stateOf,
  tokenOf,
  until,
  USAGE,
} from "../testing/support.ts";

const beds: Bed[] = [];
afterEach(async () => {
  for (const b of beds.splice(0).toReversed()) {
    await b.pool.dispose();
    await b.dispose();
  }
});

/** A restart: a second pool over the same store; `fresh` swaps in a new agent port. */
async function restart(first: Bed, fresh: boolean): Promise<Bed> {
  await first.pool.dispose();
  // A killed agent process: the scripted session ends, nobody listens any more.
  for (const s of await first.repo.listLive()) await first.port.close(s.id);
  const port = fresh ? new ScriptedAgentSession() : first.port;
  const next = await createBed({ continueFrom: { ...first.shared, port }, originSet: false });
  beds.push(next);
  return next;
}

async function started(): Promise<{ bed: Bed; id: SessionId }> {
  const bed = await createBed({
    models: [
      { id: "model-a", tier: "deep" },
      { id: "model-b", tier: "basic" },
    ],
  });
  beds.push(bed);
  const id = await openIdle(bed, mainRequest());
  return { bed, id };
}

const reviewerRequest = () =>
  scoutRequest({
    role: "reviewer",
    cwd: "/p/acme/app/.worktrees/add-login",
    work: { kind: "reviewer", persona: "security" },
  });

const textsOf = async (bed: Bed, id: SessionId) =>
  (await bed.pool.activity(id, { after: 0, limit: 50 }))
    .filter((r) => r.kind === "warning")
    .map((r) => r.text);
const removedIds = (bed: Bed) =>
  bed.scratch.calls.flatMap((c) => (c.method === "remove" ? [c.id] : []));
const unreadOf = (bed: Bed, id: SessionId) =>
  bed.queue.list({ sessionId: id }, { states: ["queued", "delivered"] });
const queueUnread = (bed: Bed, id: SessionId) =>
  bed.queue.enqueue({
    projectId: PROJECT,
    sessionId: id,
    class: "instruction",
    text: "unread",
    idempotencyKey: "unread-1",
  });

describe("recovery of read-only sessions", () => {
  test("Resume without a working sandbox", async () => {
    const bed = await createBed();
    beds.push(bed);
    const id = await openIdle(bed, scoutRequest());
    await queueUnread(bed, id);
    const next = await restart(bed, true);
    next.sandbox.result = { ok: false, reason: "nono is not installed" };
    await next.pool.recover(ORIGIN);
    expect(await stateOf(next, id)).toBe("failed");
    expect(next.port.requestOf(id)).toBeUndefined();
    expect(await textsOf(next, id)).toEqual([
      "read-only roles cannot run here: nono is not installed",
    ]);
    expect(next.scratch.calls.some((c) => c.method === "reopen")).toBe(false);
    expect(await unreadOf(next, id)).toHaveLength(1);
    expect(removedIds(next)).toEqual([id]);
  });

  test("Projects root below the temporary folder", async () => {
    const bed = await createBed();
    beds.push(bed);
    const id = await openIdle(bed, scoutRequest());
    await queueUnread(bed, id);
    const next = await restart(bed, true);
    next.sandbox.refusal = "the projects lie in a temporary folder";
    await next.pool.recover(ORIGIN);
    expect(await stateOf(next, id)).toBe("failed");
    expect(next.port.requestOf(id)).toBeUndefined();
    expect(await textsOf(next, id)).toEqual([
      "read-only roles cannot run here: the projects lie in a temporary folder",
    ]);
    expect(await unreadOf(next, id)).toHaveLength(1);
  });

  test("A sandbox refusal at a resume is shown in the session", async () => {
    const bed = await createBed();
    beds.push(bed);
    const id = await openIdle(bed, scoutRequest());
    await queueUnread(bed, id);
    const next = await restart(bed, true);
    const reason = "the agent's state folder is too wide";
    next.port.resume = async () =>
      err(domainError("unavailable", reason, { sandboxRefusal: true }));
    await next.pool.recover(ORIGIN);
    expect(await stateOf(next, id)).toBe("failed");
    expect(await textsOf(next, id)).toEqual([`read-only roles cannot run here: ${reason}`]);
    expect(await unreadOf(next, id)).toHaveLength(1);
  });

  test("A writing session resumes without a working sandbox", async () => {
    const { bed, id } = await started();
    const next = await restart(bed, true);
    next.sandbox.result = { ok: false, reason: "nono is not installed" };
    await next.pool.recover(ORIGIN);
    expect(await stateOf(next, id)).toBe("idle");
    expect(next.port.requestOf(id)).not.toHaveProperty("confinement");
  });

  test("A folder that cannot be made fails the resume", async () => {
    const bed = await createBed({ tier: "broad" });
    beds.push(bed);
    const id = await openIdle(bed, reviewerRequest());
    await queueUnread(bed, id);
    const next = await restart(bed, true);
    next.scratch.failure = domainError("scratch-failed", "the checkout is missing");
    await next.pool.recover(ORIGIN);
    expect(await stateOf(next, id)).toBe("failed");
    expect(await textsOf(next, id)).toEqual(["session folder not ready: the checkout is missing"]);
    expect(next.port.requestOf(id)).toBeUndefined();
    expect(await unreadOf(next, id)).toHaveLength(1);
  });

  test("Same place after a restart", async () => {
    const bed = await createBed({ tier: "broad" });
    beds.push(bed);
    const id = await openIdle(bed, reviewerRequest());
    const before = bed.port.requestOf(id);
    const next = await restart(bed, true);
    await next.pool.recover(ORIGIN);
    expect(await stateOf(next, id)).toBe("idle");
    const resumed = next.port.requestOf(id);
    expect(resumed?.cwd).toBe("/p/acme/app/.worktrees/add-login");
    expect(resumed?.cwd).toBe(before?.cwd ?? "missing");
    expect(resumed?.confinement).toBeDefined();
    expect(resumed?.confinement).toEqual(before?.confinement);
    expect(next.scratch.calls.filter((c) => c.method === "prepare")).toHaveLength(1);
    expect(removedIds(next)).toEqual([]);
  });

  test("A resume names the folders that were not opened in one warning", async () => {
    const NOT_OPENED = "writable folders not opened: src (not-ignored), gen (link)";
    const bed = await createBed({ tier: "broad" });
    beds.push(bed);
    const id = await openIdle(bed, reviewerRequest());
    const next = await restart(bed, true);
    next.scratch.warnings = [NOT_OPENED];
    await next.pool.recover(ORIGIN);
    expect(await stateOf(next, id)).toBe("idle");
    expect(await textsOf(next, id)).toEqual([NOT_OPENED]);
  });

  test("The folder of a session left starting is removed, not its successor's", async () => {
    const bed = await createBed();
    beds.push(bed);
    const id = await openIdle(bed, scoutRequest());
    await bed.repo.setState(id, "starting");
    const next = await restart(bed, true);
    await next.pool.recover(ORIGIN);
    expect(await stateOf(next, id)).toBe("failed");
    expect(removedIds(next)).toEqual([id]);
  });

  /** A bed whose launch waits in `prepare` while a recovery has listed it as `starting`. */
  async function launchDuringRecovery() {
    const bed = await createBed({ originSet: false });
    beds.push(bed);
    const calls = { create: 0, resume: 0 };
    const { port, repo } = bed;
    const create = port.create.bind(port);
    port.create = async (r) => {
      calls.create += 1;
      return create(r);
    };
    const resume = port.resume.bind(port);
    port.resume = async (r) => {
      calls.resume += 1;
      return resume(r);
    };
    let listed: readonly string[] = [];
    const listByStates = repo.listByStates.bind(repo);
    repo.listByStates = async (states) => {
      const rows = await listByStates(states);
      listed = rows.map((r) => r.state);
      return rows;
    };
    const release = bed.scratch.hold("prepare");
    const id = await openOk(bed, scoutRequest());
    bed.origin.set(ORIGIN);
    await until(() => bed.scratch.calls.some((c) => c.method === "prepare"));
    const recovering = bed.pool.recover(ORIGIN);
    await until(() => listed.length > 0);
    expect(listed).toEqual(["starting"]);
    return { bed, id, calls, release, recovering };
  }

  test("Launch during the start", async () => {
    const { bed, id, calls, release, recovering } = await launchDuringRecovery();
    release();
    await recovering;
    await until(async () => (await stateOf(bed, id)) === "idle");
    expect(await bed.repo.listBySubject({ kind: "change", id: CHANGE })).toHaveLength(1);
    expect(calls).toEqual({ create: 1, resume: 0 });
    expect(removedIds(bed)).toEqual([]);
  });

  test("Launch stopped during the start", async () => {
    const { bed, id, calls, release, recovering } = await launchDuringRecovery();
    const stopped = bed.pool.close(id);
    release();
    await Promise.all([recovering, stopped]);
    expect(await stateOf(bed, id)).toBe("closed");
    expect(await bed.repo.listBySubject({ kind: "change", id: CHANGE })).toHaveLength(1);
    expect(calls).toEqual({ create: 0, resume: 0 });
    expect(removedIds(bed)).toEqual([id]);
  });

  test("A session stopped before its recovery is not resumed", async () => {
    const bed = await createBed();
    beds.push(bed);
    const id = await openIdle(bed, scoutRequest());
    const next = await restart(bed, true);
    const listByStates = next.repo.listByStates.bind(next.repo);
    next.repo.listByStates = async (states) => {
      const rows = await listByStates(states);
      await next.pool.close(id);
      return rows;
    };
    await next.pool.recover(ORIGIN);
    expect(await stateOf(next, id)).toBe("closed");
    expect(next.port.requestOf(id)).toBeUndefined();
  });

  test("The sweep keeps the folders of sessions that are not over", async () => {
    const bed = await createBed({ originSet: false });
    beds.push(bed);
    await bed.pool.recover(ORIGIN);
    const sweeps = bed.scratch.calls.flatMap((c) => (c.method === "sweep" ? [c.keep] : []));
    expect(sweeps).toHaveLength(1);
    const keep = sweeps[0]!;
    const id = await openIdle(bed, scoutRequest());
    expect(await keep(id)).toBe(true);
    for (const state of ["pending", "starting", "idle", "running"] as const) {
      await bed.repo.setState(id, state);
      expect(await keep(id)).toBe(true);
    }
    for (const state of ["closed", "failed"] as const) {
      await bed.repo.setState(id, state);
      expect(await keep(id)).toBe(false);
    }
    expect(await keep(idOf("session", "unknown"))).toBe(false);
  });

  test("Recovery does not wait for the sweep, disposing does", async () => {
    const bed = await createBed();
    beds.push(bed);
    const id = await openIdle(bed, scoutRequest());
    const next = await restart(bed, true);
    const swept = Promise.withResolvers<void>();
    next.scratch.sweep = () => swept.promise;
    await next.pool.recover(ORIGIN);
    expect(await stateOf(next, id)).toBe("idle");
    let disposed = false;
    const disposing = next.pool.dispose().then(() => (disposed = true));
    await settled();
    expect(disposed).toBe(false);
    swept.resolve();
    await disposing;
  });
});

describe("recovery", () => {
  test("Restart delivers unread Inputs once", async () => {
    const { bed, id } = await started();
    const oldToken = tokenOf(bed, id);
    await enqueueOk(bed, id, "instruction", "first, read");
    await until(async () => (await stateOf(bed, id)) === "running");
    // Steered into the running turn: delivered, not read yet.
    await enqueueOk(bed, id, "instruction", "delivered unread");
    await until(() => bed.port.delivered(id).length === 2);
    // Queued behind the running turn without going through the pool: stays queued.
    await bed.queue.enqueue({
      projectId: PROJECT,
      sessionId: id,
      class: "instruction",
      text: "queued",
      idempotencyKey: "queued-1",
    });
    const next = await restart(bed, true);
    await next.pool.recover(ORIGIN);
    await until(() => next.port.delivered(id).length === 2);
    expect(next.port.delivered(id).map((d) => d.text)).toEqual(["delivered unread", "queued"]);
    expect(await next.queue.list({ sessionId: id }, { states: ["read"] })).toHaveLength(2);
    expect(next.port.requestOf(id)?.preamble).toBeUndefined();
    expect(next.tokens.resolve(oldToken)).toBeUndefined();
    expect(next.tokens.resolve(tokenOf(next, id))?.sessionId).toBe(id);
    await Bun.sleep(30);
    expect(next.port.delivered(id)).toHaveLength(2);
  });

  test("a resumed session and a reopened one publish their state", async () => {
    const { bed, id } = await started();
    const scout = await openIdle(bed, scoutRequest({ taskId: "t-1" }));
    await bed.repo.setState(scout, "starting");
    const next = await restart(bed, true);
    const from = next.bus.published.length;
    await next.pool.recover(ORIGIN);
    const states = () =>
      next.bus.published
        .slice(from)
        .flatMap((e) => (e.type === "session.state-changed" ? [e.payload] : []));
    await until(() => states().some((s) => s.sessionId === scout && s.state === "failed"));
    expect(states().find((s) => s.sessionId === id)?.state).toBe("idle");
    const successor = states().find((s) => s.sessionId !== id && s.sessionId !== scout);
    expect(successor?.state).toBe("pending");
  });

  test("A restart resumes on the stored decision without asking the decider", async () => {
    const { bed, id } = await started();
    const stored = await bed.repo.find(id);
    const asked = bed.decider.requests.length;
    const next = await restart(bed, true);
    await next.pool.recover(ORIGIN);
    await until(async () => (await stateOf(next, id)) === "idle");
    expect(next.decider.requests).toHaveLength(asked);
    expect((await next.repo.find(id))?.decisionId).toBe(stored?.decisionId ?? "missing");
    expect(stored?.decisionId).not.toBeNull();
  });

  test("Pending session keeps its pack after a restart", async () => {
    const bed = await createBed({ tier: "deep", originSet: false });
    beds.push(bed);
    const pack = { versionId: "v1", phaseId: "build" };
    const id = await openOk(bed, mainRequest({ pack }));
    const next = await restart(bed, true);
    await next.pool.recover(ORIGIN);
    await until(async () => (await stateOf(next, id)) === "idle");
    expect(next.skills.requests).toEqual([expect.objectContaining({ sessionId: id, pack })]);
  });

  test("Failed resume keeps Inputs", async () => {
    const { bed, id } = await started();
    await enqueueOk(bed, id, "instruction", "go");
    await until(async () => (await stateOf(bed, id)) === "running");
    await enqueueOk(bed, id, "instruction", "unread");
    await until(() => bed.port.delivered(id).length === 2);
    const next = await restart(bed, true);
    next.port.resume = async () => err(domainError("unavailable", "agent says no"));
    await next.pool.recover(ORIGIN);
    await until(async () => (await stateOf(next, id)) === "failed");
    expect(
      next.bus.published.some((e) => e.type === "session.ended" && e.payload.reason === "failed"),
    ).toBe(true);
    const unread = await next.queue.list({ sessionId: id }, { states: ["queued", "delivered"] });
    expect(unread).toHaveLength(1);
  });

  test("Waiting for the recovery", async () => {
    const bed = await createBed();
    beds.push(bed);
    const ids = [
      await openIdle(bed, scoutRequest({ taskId: "t-1" })),
      await openIdle(bed, scoutRequest({ taskId: "t-2" })),
      await openIdle(bed, scoutRequest({ taskId: "t-3" })),
    ];
    const next = await restart(bed, true);
    let done = false;
    const waiting = next.pool.recovered().then(() => (done = true));
    await settled();
    expect(done).toBe(false);
    const find = next.repo.find.bind(next.repo);
    next.repo.find = async (id) => {
      if (id === ids[0]) throw new Error("store down");
      return find(id);
    };
    await next.pool.recover(ORIGIN);
    await waiting;
    expect(next.port.requestOf(ids[1]!)).toBeDefined();
    expect(next.port.requestOf(ids[2]!)).toBeDefined();
    expect(next.logger.logs).toContainEqual({
      level: "warn",
      msg: "session recovery failed",
      fields: { sessionId: ids[0]!, error: "Error" },
    });
  });

  /** A restarted bed with two idle sessions to recover. */
  async function twoToRecover() {
    const bed = await createBed();
    beds.push(bed);
    const broken = await openIdle(bed, scoutRequest({ taskId: "t-1" }));
    const healthy = await openIdle(bed, scoutRequest({ taskId: "t-2" }));
    return { next: await restart(bed, true), broken, healthy };
  }

  test("A session whose resume throws fails and does not stop the others", async () => {
    const { next, broken, healthy } = await twoToRecover();
    const resume = next.port.resume.bind(next.port);
    next.port.resume = async (r) => {
      const resumed = await resume(r);
      if (next.port.requestOf(broken) === r) {
        throw Object.assign(new Error("/home/u/x"), { code: "EACCES" });
      }
      return resumed;
    };
    await next.pool.recover(ORIGIN);
    expect(next.logger.logs).toContainEqual({
      level: "warn",
      msg: "session recovery failed",
      fields: { sessionId: broken, error: "Error", code: "EACCES" },
    });
    expect(JSON.stringify(next.logger.logs)).not.toContain("/home/u");
    expect(await stateOf(next, broken)).toBe("failed");
    expect(endedReasons(next, broken)).toEqual(["failed"]);
    expect(await next.port.state(broken)).toEqual({ ok: true, value: "closed" });
    expect(await stateOf(next, healthy)).toBe("idle");
    expect(endedReasons(next, healthy)).toEqual([]);
  });

  test("A session whose resume cannot be stored fails", async () => {
    const { next, broken, healthy } = await twoToRecover();
    const setState = next.repo.setState.bind(next.repo);
    next.repo.setState = async (id, state, patch) => {
      if (id === broken && state === "idle") throw new Error("store down");
      return setState(id, state, patch);
    };
    await next.pool.recover(ORIGIN);
    expect(await stateOf(next, broken)).toBe("failed");
    expect(endedReasons(next, broken)).toEqual(["failed"]);
    expect(await stateOf(next, healthy)).toBe("idle");
  });

  test("A session stopped while its recovery throws is closed, not failed", async () => {
    const { next, broken } = await twoToRecover();
    const setState = next.repo.setState.bind(next.repo);
    let stopped: Promise<unknown> | undefined;
    next.repo.setState = async (id, state, patch) => {
      if (id === broken && state === "idle") {
        stopped = next.pool.close(broken);
        throw new Error("store down");
      }
      return setState(id, state, patch);
    };
    await next.pool.recover(ORIGIN);
    expect(await stopped).toEqual({ ok: true, value: undefined });
    expect(await stateOf(next, broken)).toBe("closed");
    expect(endedReasons(next, broken)).toEqual(["closed"]);
  });

  test("A broken session that cannot be stored as failed is logged", async () => {
    const { next, broken, healthy } = await twoToRecover();
    const setState = next.repo.setState.bind(next.repo);
    next.repo.setState = async (id, state, patch) => {
      if (id === broken) throw new TypeError("store down");
      return setState(id, state, patch);
    };
    await next.pool.recover(ORIGIN);
    expect(next.logger.logs).toContainEqual({
      level: "warn",
      msg: "broken session not ended",
      fields: { sessionId: broken, error: "TypeError" },
    });
    expect(endedReasons(next, broken)).toEqual([]);
    expect(await stateOf(next, healthy)).toBe("idle");
  });

  test("A session this pool already brought up is kept when its recovery throws", async () => {
    const { next, broken } = await twoToRecover();
    next.origin.set(ORIGIN);
    expect(await next.pool.rest(broken)).toEqual({ ok: true, value: undefined });
    expect(await next.pool.reattach(broken)).toEqual({ ok: true, value: undefined });
    const find = next.repo.find.bind(next.repo);
    let thrown = false;
    next.repo.find = async (id) => {
      if (id !== broken || thrown) return find(id);
      thrown = true;
      throw new Error("store down");
    };
    await next.pool.recover(ORIGIN);
    expect(thrown).toBe(true);
    expect(await stateOf(next, broken)).toBe("idle");
    expect(endedReasons(next, broken)).toEqual([]);
  });

  test("A resume that throws while the pool is disposed leaves the session stored", async () => {
    const { next, broken } = await twoToRecover();
    let disposing: Promise<void> | undefined;
    const requeue = next.delivery.requeue.bind(next.delivery);
    next.delivery.requeue = async (s) => {
      if (s !== broken) return requeue(s);
      disposing = next.pool.dispose();
      throw new Error("shutting down");
    };
    await next.pool.recover(ORIGIN);
    await disposing;
    expect(await stateOf(next, broken)).toBe("idle");
    expect(endedReasons(next, broken)).toEqual([]);
  });

  test("The recovery promise resolves when the recovery itself fails", async () => {
    const bed = await createBed();
    beds.push(bed);
    const next = await restart(bed, true);
    next.repo.listByStates = async () => {
      throw new Error("store down");
    };
    const failed = next.pool.recover(ORIGIN).then(
      () => false,
      () => true,
    );
    await next.pool.recovered();
    expect(await failed).toBe(true);
  });

  test("Pending sessions wait for slots again", async () => {
    const bed = await createBed({ originSet: false });
    beds.push(bed);
    const id = await openOk(bed, scoutRequest());
    const next = await restart(bed, true);
    await next.pool.recover(ORIGIN);
    await until(async () => (await stateOf(next, id)) === "idle");
  });

  test("Starting sessions are failed and opened again", async () => {
    const bed = await createBed();
    beds.push(bed);
    const id = await openIdle(bed, scoutRequest());
    await bed.repo.setState(id, "starting");
    const next = await restart(bed, true);
    await next.pool.recover(ORIGIN);
    expect(await stateOf(next, id)).toBe("failed");
    await until(async () => {
      const all = await next.pool.listSessions({ changeId: CHANGE });
      return all.length === 2 && all.some((v) => v.id !== id && v.state === "idle");
    });
  });

  test.each([
    { role: "main", request: mainRequest() },
    { role: "shaping", request: shapingRequest() },
  ])("Starting $role session is failed", async ({ request }) => {
    const bed = await createBed({ tier: "deep" });
    beds.push(bed);
    const id = await openIdle(bed, request);
    await bed.repo.setState(id, "starting");
    await queueUnread(bed, id);
    const next = await restart(bed, true);
    await next.pool.recover(ORIGIN);
    expect(await stateOf(next, id)).toBe("failed");
    expect(endedReasons(next, id)).toEqual(["failed"]);
    expect((await unreadOf(next, id)).map((i) => i.text)).toEqual(["unread"]);
    expect(await next.repo.listBySubject(request.subject)).toHaveLength(1);
  });

  test("Replaced session is not resumed", async () => {
    const { bed, id } = await started();
    const old = await bed.repo.find(id);
    if (old === undefined) throw new Error("no session");
    const next = idOf("session", "s-next");
    await bed.repo.insert({ ...old, id: next, generation: 2, createdAt: bed.clock.now() });
    const after = await restart(bed, true);
    await after.pool.recover(ORIGIN);
    expect(await stateOf(after, id)).toBe("closed");
    expect(endedReasons(after, id)).toEqual(["closed"]);
    expect(after.port.requestOf(id)).toBeUndefined();
    await until(async () => (await stateOf(after, next)) === "idle");
  });

  test("a resting session that was replaced is closed", async () => {
    const bed = await createBed();
    beds.push(bed);
    const id = await openIdle(bed, scoutRequest());
    await bed.pool.rest(id);
    const old = await bed.repo.find(id);
    if (old === undefined) throw new Error("no session");
    const next = idOf("session", "s-next");
    await bed.repo.insert({ ...old, id: next, createdAt: bed.clock.now() });
    const after = await restart(bed, true);
    await after.pool.recover(ORIGIN);
    expect(await stateOf(after, id)).toBe("closed");
    await until(async () => (await stateOf(after, next)) === "idle");
  });

  test("Successor stored before the starting session fails", async () => {
    const bed = await createBed();
    beds.push(bed);
    const id = await openIdle(bed, scoutRequest({ taskId: "t-1" }));
    await bed.repo.setState(id, "starting");
    await bed.queue.enqueue({
      projectId: PROJECT,
      sessionId: id,
      class: "instruction",
      text: "the scout task",
      idempotencyKey: "task-1",
    });
    const next = await restart(bed, true);
    const seen: string[][] = [];
    next.bus.subscribe("session.ended", async () => {
      const all = await next.repo.listBySubject({ kind: "change", id: CHANGE });
      seen.push(all.filter((s) => s.taskId === "t-1").map((s) => s.state));
    });
    await next.pool.recover(ORIGIN);
    await until(() => seen.length > 0);
    expect(seen[0]?.toSorted()).toEqual(["failed", "pending"]);
    const all = await next.repo.listBySubject({ kind: "change", id: CHANGE });
    const successor = all.find((s) => s.id !== id);
    const held = await next.queue.list(
      { sessionId: successor?.id ?? id },
      { states: ["queued", "delivered", "read"] },
    );
    expect(held.map((i) => i.text)).toContain("the scout task");
  });

  test("Starting session fails without a successor", async () => {
    const bed = await createBed();
    beds.push(bed);
    const id = await openIdle(bed, scoutRequest({ taskId: "t-1" }));
    await bed.repo.setState(id, "starting");
    const next = await restart(bed, true);
    next.repo.insert = async () => {
      throw new Error("store down");
    };
    await next.pool.recover(ORIGIN);
    await until(async () => (await stateOf(next, id)) === "failed");
    expect(
      next.bus.published.some((e) => e.type === "session.ended" && e.payload.reason === "failed"),
    ).toBe(true);
  });

  test("Successor of a failed session keeps the brief", async () => {
    const bed = await createBed();
    beds.push(bed);
    const brief = { kind: "change-main", name: "Billing" } as const;
    const id = await openIdle(bed, scoutRequest({ brief }));
    await bed.repo.setState(id, "starting");
    const next = await restart(bed, true);
    await next.pool.recover(ORIGIN);
    await until(
      async () => (await next.repo.listBySubject({ kind: "change", id: CHANGE })).length === 2,
    );
    const all = await next.repo.listBySubject({ kind: "change", id: CHANGE });
    expect(all.find((s) => s.id !== id)?.brief).toEqual(brief);
  });

  test("Successor of a failed session keeps the brief: a main session that is replaced", async () => {
    const bed = await createBed({ tier: "deep" });
    beds.push(bed);
    const brief = { kind: "change-main", name: "Billing" } as const;
    const id = await openIdle(bed, mainRequest({ brief }));
    bed.port.emit(id, { kind: "exited", code: 1 });
    await until(async () => (await stateOf(bed, id)) === "failed");
    const successor = await replaceOk(bed, id);
    expect(successor).not.toBe(id);
    expect((await bed.repo.find(successor))?.brief).toEqual(brief);
  });

  test("Successor keeps the pin", async () => {
    const bed = await createBed({ models: [{ id: "model-a" }, { id: "model-b" }], tier: "broad" });
    beds.push(bed);
    const model = modelRef("model-b");
    const unitId = idOf("unit", "u-1");
    const facts = {
      unitId,
      attempt: 2,
      triedModels: [modelRef("model-a")],
      pin: { model, effort: "high" },
    } as const;
    const id = await openIdle(
      bed,
      scoutRequest({
        role: "implementer",
        work: { kind: "implementer", difficulty: "medium", tags: [], files: [], fixRound: 2 },
        ...facts,
      }),
    );
    await bed.repo.setState(id, "starting");
    const next = await restart(bed, true);
    await next.pool.recover(ORIGIN);
    const successor = async () =>
      (await next.repo.listBySubject({ kind: "change", id: CHANGE })).find((s) => s.id !== id);
    await until(async () => (await successor())?.state === "idle");
    const after = await successor();
    if (after === undefined) throw new Error("no successor");
    expect(after).toMatchObject(facts);
    expect(next.port.requestOf(after.id)?.model).toEqual(model);
    expect(bed.decider.requests).toHaveLength(0);
    await enqueueOk(next, after.id, "instruction", "go");
    await until(async () => (await stateOf(next, after.id)) === "running");
    next.port.finishTurn(after.id, USAGE);
    await until(async () => (await next.usage.list({})).length === 1);
    expect((await next.usage.list({}))[0]?.unitId).toBe(unitId);
  });

  test("dispose during start", async () => {
    const bed = await createBed();
    beds.push(bed);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const create = bed.port.create.bind(bed.port);
    bed.port.create = async (req) => {
      await gate;
      return create(req);
    };
    const id = await openOk(bed, scoutRequest());
    await until(async () => (await stateOf(bed, id)) === "starting");
    const disposing = bed.pool.dispose();
    release();
    await disposing;
    expect(await stateOf(bed, id)).toBe("starting");
    const next = await restart(bed, true);
    await next.pool.recover(ORIGIN);
    await until(async () => {
      const all = await next.pool.listSessions({
        changeId: CHANGE,
      });
      return all.some((v) => v.state === "idle");
    });
    expect(await stateOf(next, id)).toBe("failed");
  });

  test("Updates after dispose do not fail the session", async () => {
    const { bed, id } = await started();
    await enqueueOk(bed, id, "instruction", "go");
    await until(async () => (await stateOf(bed, id)) === "running");
    await bed.pool.dispose();
    bed.port.emit(id, {
      kind: "turn-ended",
      reason: "failed",
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    });
    bed.port.emit(id, { kind: "exited", code: 137 });
    await Bun.sleep(30);
    expect(await stateOf(bed, id)).toBe("running");
    expect(bed.bus.published.some((e) => e.type === "session.ended")).toBe(false);
    const next = await restart(bed, false);
    await next.pool.recover(ORIGIN);
    await until(async () => (await stateOf(next, id)) !== "running");
    expect(await stateOf(next, id)).toBe("idle");
  });

  test("Undecided trigger after a restart", async () => {
    const { bed, id } = await started();
    await enqueueOk(bed, id, "instruction", "go");
    await until(async () => (await stateOf(bed, id)) === "running");
    const input = await enqueueOk(bed, id, "instruction", "ci broke", {
      kind: "ci-failed",
      id: "ci:1",
    });
    expect((await bed.repo.triggerOf(input.id))?.outcome).toBeNull();
    const next = await restart(bed, true);
    await next.pool.recover(ORIGIN);
    await until(() => next.port.delivered(id).length === 1);
    const before = (await next.repo.find(id))?.effort;
    const target = before === "xhigh" ? "low" : "xhigh";
    next.decider.answerNext("effort", { effort: target, reason: "ci" });
    next.port.emit(id, { kind: "tool-call", name: "t", status: "completed" });
    await until(async () => (await next.repo.triggerOf(input.id))?.outcome === "changed");
    expect((await next.repo.find(id))?.effort).toBe(target);
  });

  test("Milestone enqueued before the resume keeps its effort decision", async () => {
    const bed = await createBed({ tier: "deep" });
    beds.push(bed);
    bed.decider.answerNext("session", {
      model: { agentId: "agent-a", modelId: "model-a" },
      effort: "medium",
      reason: "fits",
    });
    const id = await openIdle(bed, mainRequest());
    const next = await restart(bed, true);
    const asked = next.decider.requests.length;
    next.decider.answerNext("effort", { effort: "high", reason: "answer" });

    const input = await enqueueOk(next, id, "answer", "approved", { kind: "answer", id: "a-1" });

    await Bun.sleep(30);
    expect((await next.repo.triggerOf(input.id))?.outcome).toBeNull();
    expect(next.decider.requests).toHaveLength(asked);
    await next.pool.recover(ORIGIN);
    await until(() => next.port.delivered(id).length === 1);
    expect(next.decider.requests).toHaveLength(asked + 1);
    expect((await next.repo.triggerOf(input.id))?.outcome).toBe("changed");
    expect((await next.repo.find(id))?.effort).toBe("high");
    expect(next.port.delivered(id).map((d) => d.text)).toEqual(["approved"]);
  });
});
