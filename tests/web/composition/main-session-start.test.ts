import { afterEach, describe, expect, test } from "bun:test";
import {
  domainError,
  err,
  idOf,
  ok,
  type ChangeId,
  type LogFields,
  type Logger,
  type SessionId,
} from "@livespec/contracts";
import { sqliteChangeRepositories } from "@livespec/changes";
import { noopLogger } from "@livespec/contracts/fakes";
import type { Scope } from "@livespec/di";
import { sqliteReviewRepositories } from "@livespec/reviews";
import {
  ChangesToken,
  EventBusToken,
  InputQueueToken,
  McpOriginToken,
  RepoWorkspaceToken,
  SessionPoolToken,
  StoreToken,
  VerifyRunnerToken,
  type Store,
} from "../../../apps/web/src/lib/server/composition/tokens.ts";
import type { AppAdapters } from "../../../apps/web/src/lib/server/composition/wire.ts";
import {
  createWorld,
  mainSessionOf,
  ScriptedAcpSessions,
  seedChange,
  seedProject,
  sessionStartOf,
  startChange,
  until,
  wireSessions,
  type SessionWorld,
} from "../support/sessions.ts";
import {
  findingOf as findingIn,
  roundOf,
} from "../../../packages/reviews/tests/testing/builders.ts";

const ORIGIN = "http://127.0.0.1:4321";

let world: SessionWorld | undefined;
const apps: Scope[] = [];
const releases: (() => void)[] = [];
afterEach(async () => {
  for (const release of releases.splice(0)) release();
  for (const app of apps.splice(0)) await app.dispose().catch(() => undefined);
  await world?.dispose();
  world = undefined;
});

function wire(port: ScriptedAcpSessions, extra: Partial<AppAdapters> = {}): Scope {
  if (world === undefined) throw new Error("no world");
  const app = wireSessions(world, { agentSessions: port, extra });
  apps.push(app);
  return app;
}

async function stop(app: Scope): Promise<void> {
  apps.splice(apps.indexOf(app), 1);
  await app.dispose();
}

const sessionsOf = (app: Scope, changeId: ChangeId) =>
  app.resolve(SessionPoolToken).listSessions({ changeId });

const stateOf = async (app: Scope, changeId: ChangeId, id: SessionId) =>
  (await sessionsOf(app, changeId)).find((s) => s.id === id)?.state;

async function holderOf(app: Scope, changeId: ChangeId): Promise<SessionId> {
  const id = await mainSessionOf(app, changeId);
  if (id === undefined) throw new Error("no main session");
  return id;
}

const isIdle = (app: Scope, changeId: ChangeId, id: SessionId) => async () =>
  (await stateOf(app, changeId, id)) === "idle";

describe("a restart during the agent start (#388)", () => {
  /** The app was stopped while the agent of the first main session was starting. */
  async function restarted() {
    world = await createWorld();
    const held = new ScriptedAcpSessions();
    held.holdStarts();
    const first = wire(held);
    const { projectId } = await seedProject(world, first);
    first.resolve(McpOriginToken).set(ORIGIN);
    const changeId = await startChange(first, projectId);
    const s1 = await holderOf(first, changeId);
    await until(() => held.isStarting(s1), "held start");
    await stop(first);
    const port = new ScriptedAcpSessions();
    const app = wire(port);
    app.resolve(McpOriginToken).set(ORIGIN);
    await sessionStartOf(app);
    const s2 = await holderOf(app, changeId);
    await until(async () => (await stateOf(app, changeId, s2)) === "running", "successor runs");
    return { app, port, changeId, s1, s2 };
  }

  test("Interrupt stops the turn of the successor and Pause closes nothing", async () => {
    const { app, port, changeId, s1, s2 } = await restarted();
    expect((await sessionsOf(app, changeId)).map((s) => s.id)).toEqual([s1, s2]);
    expect(await stateOf(app, changeId, s1)).toBe("failed");
    const changes = app.resolve(ChangesToken);
    expect((await changes.interrupt(changeId, "user")).ok).toBe(true);
    expect(await port.state(s2)).toEqual(ok("idle"));
    await until(isIdle(app, changeId, s2), "interrupted");
    expect((await changes.pause(changeId, "user")).ok).toBe(true);
    expect(await stateOf(app, changeId, s2)).toBe("idle");
  });

  test("one New session opens one session of the next generation", async () => {
    const { app, changeId, s1, s2 } = await restarted();
    const replaced = await app.resolve(ChangesToken).replaceMainSession(changeId, "user");
    expect(replaced.ok).toBe(true);
    const s3 = await holderOf(app, changeId);
    const sessions = await sessionsOf(app, changeId);
    expect(sessions.map((s) => [s.id, s.generation])).toEqual([
      [s1, 1],
      [s2, 2],
      [s3, 3],
    ]);
    const rows = (await app.resolve(ChangesToken).timeline(changeId)).filter(
      (s) => s.kind === "session-replaced",
    );
    expect(rows.map((r) => r.actor)).toEqual(["application", "user"]);
  });
});

/** The first app, whose main session has read its briefing and is idle. */
async function briefed() {
  world = await createWorld();
  const port = new ScriptedAcpSessions();
  const app = wire(port);
  const { projectId } = await seedProject(world, app);
  app.resolve(McpOriginToken).set(ORIGIN);
  const changeId = await startChange(app, projectId);
  const s1 = await holderOf(app, changeId);
  for (const count of [1, 2]) {
    await until(() => port.delivered(s1).length >= count, `Input ${count}`);
    port.finishTurn(s1);
  }
  await until(isIdle(app, changeId, s1), "briefed");
  return { app, port, projectId, changeId, s1 };
}

/** An adapter that can start sessions but resume none. */
function unresumable(): ScriptedAcpSessions {
  const port = new ScriptedAcpSessions();
  port.resume = async () => err(domainError("unavailable", "scripted: gone"));
  return port;
}

/** A started change in the store whose main session was never opened. */
async function unopenedChange() {
  world = await createWorld();
  const seeding = wire(new ScriptedAcpSessions());
  const { projectId } = await seedProject(world, seeding);
  const changeId = await seedChange(seeding.resolve(StoreToken), projectId, "per-ip-cap");
  await stop(seeding);
  return changeId;
}

/** A logger that keeps the errors and the failed port calls logged through it. */
function errorLog() {
  const errors: { msg: string; fields?: LogFields }[] = [];
  const logger: Logger = {
    ...noopLogger,
    error: (msg, fields) => errors.push(fields === undefined ? { msg } : { msg, fields }),
    warn: (msg, fields) => {
      if (msg === "changes port call failed") errors.push({ msg, ...(fields && { fields }) });
    },
    child: () => logger,
  };
  return { logger, errors };
}

describe("the start step", () => {
  test("Session that died before the stop", async () => {
    const { app: first, port, changeId, s1 } = await briefed();
    port.emit(s1, { kind: "exited", code: 1 });
    await until(async () => (await stateOf(first, changeId, s1)) === "failed", "failed");
    await stop(first);
    const app = wire(new ScriptedAcpSessions());
    app.resolve(McpOriginToken).set(ORIGIN);
    await sessionStartOf(app);
    const s2 = await holderOf(app, changeId);
    expect((await sessionsOf(app, changeId)).map((s) => s.id)).toEqual([s1, s2]);
  });

  test("Resumed session is kept", async () => {
    const { app: first, changeId, s1 } = await briefed();
    const rows = await first.resolve(ChangesToken).timeline(changeId);
    const inputs = await first.resolve(InputQueueToken).list({ sessionId: s1 });
    await stop(first);
    const app = wire(new ScriptedAcpSessions());
    app.resolve(McpOriginToken).set(ORIGIN);
    await sessionStartOf(app);
    expect((await sessionsOf(app, changeId)).map((s) => s.id)).toEqual([s1]);
    expect(await app.resolve(ChangesToken).timeline(changeId)).toEqual(rows);
    const after = await app.resolve(InputQueueToken).list({ sessionId: s1 });
    expect(after.map((i) => i.id)).toEqual(inputs.map((i) => i.id));
  });

  test("ends while an agent holds its delivery", async () => {
    const { app: first, changeId, s1 } = await briefed();
    // A second entered phase makes the entry a milestone, which goes through the pool.
    const repo = sqliteChangeRepositories(first.resolve(StoreToken));
    const steps = await repo.timeline(changeId);
    const entered = steps.find((s) => s.kind === "phase-entered");
    if (entered === undefined) throw new Error("no phase entered");
    await repo.appendSteps([{ ...entered, seq: steps.length + 1 }]);
    await stop(first);
    const port = unresumable();
    releases.push(port.holdDeliveries());
    const asked = Promise.withResolvers<void>();
    releases.push(asked.resolve);
    const deliver = port.deliver.bind(port);
    port.deliver = (id, input) => {
      asked.resolve();
      return deliver(id, input);
    };
    // The entry is rendered only once the agent holds the context.
    const render = async () => {
      await asked.promise;
      return ok("the phase entry");
    };
    const app = wire(port, { phaseEntries: { render } });
    app.resolve(McpOriginToken).set(ORIGIN);
    await sessionStartOf(app);
    const s2 = await holderOf(app, changeId);
    expect(s2).not.toBe(s1);
    expect(port.delivered(s2)).toEqual([]);
    const inputs = await app.resolve(InputQueueToken).list({ sessionId: s2 });
    expect(inputs.map((i) => i.text)).toContain("the phase entry");
  });

  test("a running step ends before the pool is disposed", async () => {
    const changeId = await unopenedChange();
    const rendering = Promise.withResolvers<void>();
    const gate = Promise.withResolvers<void>();
    releases.push(gate.resolve);
    const app = wire(new ScriptedAcpSessions(), {
      phaseEntries: {
        render: async () => {
          rendering.resolve();
          await gate.promise;
          return ok("phase entry");
        },
      },
    });
    const order: string[] = [];
    const pool = app.resolve(SessionPoolToken);
    const dispose = pool.dispose.bind(pool);
    pool.dispose = async () => {
      order.push("pool");
      await dispose();
    };
    void sessionStartOf(app).then(() => order.push("step"));
    app.resolve(McpOriginToken).set(ORIGIN);
    await rendering.promise;
    const disposing = stop(app);
    await new Promise((resolve) => setImmediate(resolve));
    expect(order).toEqual([]);
    gate.resolve();
    await disposing;
    expect(order).toEqual(["step", "pool"]);
    const after = wire(new ScriptedAcpSessions());
    expect(await sessionsOf(after, changeId)).toHaveLength(1);
  });

  test("a step that is running when disposal begins still briefs its session", async () => {
    const changeId = await unopenedChange();
    const opening = Promise.withResolvers<void>();
    const gate = Promise.withResolvers<void>();
    releases.push(gate.resolve);
    const { logger, errors } = errorLog();
    const app = wire(new ScriptedAcpSessions(), {
      logger,
      phaseEntries: { render: async () => ok("phase entry") },
    });
    const workspace = app.resolve(RepoWorkspaceToken);
    const openChange = workspace.openChange.bind(workspace);
    workspace.openChange = async (...args) => {
      opening.resolve();
      await gate.promise;
      return openChange(...args);
    };
    app.resolve(McpOriginToken).set(ORIGIN);
    await opening.promise;
    const disposing = stop(app);
    gate.resolve();
    await disposing;
    expect(errors).toEqual([]);
    const after = wire(new ScriptedAcpSessions());
    const session = await holderOf(after, changeId);
    const inputs = await after.resolve(InputQueueToken).list({ sessionId: session });
    expect(inputs.map((i) => i.idempotencyKey)).toEqual([
      `change:${changeId}:context`,
      expect.stringContaining(`change:${changeId}:phase:build:1`),
    ]);
  });
});

/** Stores a finding of another change that was moved to `changeId`. */
async function moveFindingTo(store: Store, changeId: ChangeId) {
  const change = await sqliteChangeRepositories(store).get(changeId);
  if (change === undefined) throw new Error("no change");
  const { projectId } = change;
  const origin = await seedChange(store, projectId, "origin", { stage: "not-started" });
  const round = roundOf("r-moved", { changeId: origin, projectId, state: "completed" });
  const repo = sqliteReviewRepositories(store);
  await repo.insertRound(round);
  const finding = findingIn("f-moved", round, {
    disposition: {
      kind: "moved-to-change",
      changeId,
      reason: "owned there",
      by: "user",
      at: new Date(0).toISOString(),
    },
  });
  await repo.insertFindings([finding]);
}

/** A start step that is opening its change worktree when the disposal of the app begins. */
async function disposedWhileOpening(prepare: (app: Scope, changeId: ChangeId) => Promise<void>) {
  const changeId = await unopenedChange();
  const opening = Promise.withResolvers<void>();
  const gate = Promise.withResolvers<void>();
  releases.push(gate.resolve);
  const { logger, errors } = errorLog();
  const app = wire(new ScriptedAcpSessions(), {
    logger,
    phaseEntries: { render: async () => ok("phase entry") },
  });
  const workspace = app.resolve(RepoWorkspaceToken);
  const openChange = workspace.openChange.bind(workspace);
  workspace.openChange = async (...args) => {
    opening.resolve();
    await gate.promise;
    return openChange(...args);
  };
  await prepare(app, changeId);
  app.resolve(McpOriginToken).set(ORIGIN);
  await opening.promise;
  const disposing = stop(app);
  gate.resolve();
  await disposing;
  const after = wire(new ScriptedAcpSessions());
  const session = await holderOf(after, changeId);
  const inputs = await after.resolve(InputQueueToken).list({ sessionId: session });
  return { changeId, errors, inputs };
}

describe("incoming findings of a briefing that runs while the app is being disposed", () => {
  test("the context names a moved finding and the hand-over finds it there", async () => {
    const { changeId, errors, inputs } = await disposedWhileOpening(async (app, id) => {
      await moveFindingTo(app.resolve(StoreToken), id);
    });
    expect(errors).toEqual([]);
    const context = inputs.find((i) => i.idempotencyKey === `change:${changeId}:context`);
    expect(context?.text).toContain(", f-moved):");
    expect(inputs.filter((i) => i.idempotencyKey.endsWith(":handoff"))).toEqual([]);
  });

  test("a finding moved while the context is written is handed over", async () => {
    const { errors, inputs } = await disposedWhileOpening(async (app, id) => {
      const store = app.resolve(StoreToken);
      const queue = app.resolve(InputQueueToken);
      const enqueue = queue.enqueue.bind(queue);
      queue.enqueue = async (input, opts) => {
        const context = JSON.stringify(input).includes(`"change:${id}:context"`);
        if (context) await moveFindingTo(store, id);
        return enqueue(input, opts);
      };
    });
    expect(errors).toEqual([]);
    expect(inputs.filter((i) => i.text.includes(", f-moved):"))).toEqual([]);
    expect(inputs.filter((i) => i.idempotencyKey === "finding:f-moved:handoff")).toHaveLength(1);
  });
});

describe("a start step that begins while the app is being disposed", () => {
  test("runs both passes to their end", async () => {
    const changeId = await unopenedChange();
    const { logger, errors } = errorLog();
    const app = wire(new ScriptedAcpSessions(), {
      logger,
      phaseEntries: { render: async () => ok("phase entry") },
    });
    const done = sessionStartOf(app);
    // Created after the step, so disposed before it: the step begins inside this window.
    const runner = app.resolve(VerifyRunnerToken);
    const stopRunner = runner.stop.bind(runner);
    runner.stop = async () => {
      await done;
      await stopRunner();
    };
    const origin = app.resolve(McpOriginToken);
    const disposing = stop(app);
    origin.set(ORIGIN);
    await disposing;
    expect(errors).toEqual([]);
    const after = wire(new ScriptedAcpSessions());
    const session = await holderOf(after, changeId);
    const inputs = await after.resolve(InputQueueToken).list({ sessionId: session });
    expect(inputs.map((i) => i.idempotencyKey)).toContain(`change:${changeId}:context`);
  });
});

describe("a session that waits after an interrupt", () => {
  const enqueue = async (
    app: Scope,
    changeId: ChangeId,
    cls: "instruction" | "signal",
    text: string,
  ) => {
    const change = await app.resolve(ChangesToken).get(changeId);
    if (!change.ok) throw new Error(change.error.code);
    const queued = await app.resolve(InputQueueToken).enqueue({
      projectId: change.value.projectId,
      sessionId: await holderOf(app, changeId),
      class: cls,
      text,
      idempotencyKey: `test:${text}`,
    });
    if (!queued.ok) throw new Error(queued.error.code);
  };

  /** Interrupted with a queued signal, then replaced by the app start as its resume failed. */
  async function replacedWaiting() {
    const { app: first, projectId, changeId, s1 } = await briefed();
    await enqueue(first, changeId, "instruction", "go");
    await until(async () => (await stateOf(first, changeId, s1)) === "running", "turn");
    const interrupted = await first.resolve(ChangesToken).interrupt(changeId, "user");
    if (!interrupted.ok) throw new Error(interrupted.error.code);
    await until(isIdle(first, changeId, s1), "interrupted");
    await enqueue(first, changeId, "signal", "ci passed");
    await stop(first);

    const port = unresumable();
    const app = wire(port);
    app.resolve(McpOriginToken).set(ORIGIN);
    await sessionStartOf(app);
    const s2 = await holderOf(app, changeId);
    expect(s2).not.toBe(s1);
    await until(isIdle(app, changeId, s2), "successor launched");
    return { app, port, projectId, changeId, s2 };
  }

  test("Automatic replacement keeps waiting", async () => {
    const { app, port, projectId, changeId, s2 } = await replacedWaiting();
    // Resolves after a scheduler pass, so a wake requested before it has been served.
    await app.resolve(EventBusToken).publish([
      {
        id: idOf("event", "unrelated"),
        type: "change.resumed",
        occurredAt: new Date(0),
        projectId,
        payload: { changeId: idOf("change", "unrelated") },
      },
    ]);
    expect(await stateOf(app, changeId, s2)).toBe("idle");
    expect(port.delivered(s2)).toEqual([]);
    const inputs = await app.resolve(InputQueueToken).list({ sessionId: s2 });
    const keys = inputs.map((i) => i.idempotencyKey);
    expect(keys).toEqual(
      expect.arrayContaining([
        "test:ci passed",
        `change:${changeId}:context:${s2}`,
        `session:${s2}:handoff`,
      ]),
    );
    expect(keys.some((k) => k.startsWith(`change:${changeId}:phase:`) && k.endsWith(s2))).toBe(
      true,
    );
  });

  test("Instruction ends an inherited wait", async () => {
    const { app, port, changeId, s2 } = await replacedWaiting();
    await enqueue(app, changeId, "instruction", "go on");
    await until(async () => (await stateOf(app, changeId, s2)) === "running", "turn");
    expect(port.delivered(s2).length).toBeGreaterThan(0);
  });
});
