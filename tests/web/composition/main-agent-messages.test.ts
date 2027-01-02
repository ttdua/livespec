import { Database } from "bun:sqlite";
import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { testAppConfig } from "@livespec/config/testing";
import { domainError, err, idOf, ok, type SessionId } from "@livespec/contracts";
import { noopLogger } from "@livespec/contracts/fakes";
import { fakeForgeAdapters } from "@livespec/forge/testing";
import { InMemoryKeychain } from "@livespec/mcp-library/fakes";
import { orchestratorMigrations } from "@livespec/orchestrator/server";
import { sqliteSessionRepository, type SessionPool } from "@livespec/session-pool/server";
import { composeApp } from "../../../apps/web/src/lib/server/composition/compose.ts";
import {
  baseRunReportsOf,
  boundBaseRunReports,
} from "../../../apps/web/src/lib/server/composition/main-agent-messages.ts";
import {
  ChangesToken,
  EffectDispatcherToken,
  InputQueueToken,
  SessionPoolToken,
  StoreToken,
  UnitsToken,
} from "../../../apps/web/src/lib/server/composition/tokens.ts";
import { startEffects } from "../../../apps/web/src/lib/server/composition/wire.ts";
import { until, type ScriptedAcpSessions } from "../support/sessions.ts";
import { holderOf, restartHarness, stateOf } from "./support/restarts.ts";
import { changeInPlan, setup, VERIFY, type World } from "./support/units-world.ts";

const MESSAGE = {
  projectId: idOf("project", "p1"),
  changeId: idOf("change", "c1"),
  key: "units:base-runs:c1:1",
  text: "The base runs of the plan have ended.",
};
const MAIN = idOf("session", "s1");

type Enqueue = Parameters<SessionPool["enqueue"]>;

function reports(main: SessionId | undefined, refusal?: "session-not-found" | "invalid-input") {
  const enqueued: Enqueue[] = [];
  const warnings: unknown[] = [];
  const port = baseRunReportsOf(
    { current: async () => main },
    () => ({
      enqueue: async (...args: Enqueue) => {
        enqueued.push(args);
        // The port reads only whether it was stored.
        return refusal === undefined ? ok({} as never) : err(domainError(refusal, "not stored"));
      },
    }),
    { ...noopLogger, warn: (msg, fields) => void warnings.push([msg, fields]) },
  );
  return { port, enqueued, warnings };
}

describe("the message about ended base runs", () => {
  test("is a signal to the main session, delivered in the background", async () => {
    const { port, enqueued } = reports(MAIN);
    await port.send(MESSAGE);
    expect(enqueued).toEqual([
      [
        MAIN,
        {
          projectId: MESSAGE.projectId,
          class: "signal",
          text: MESSAGE.text,
          idempotencyKey: MESSAGE.key,
        },
        undefined,
        { delivery: "background" },
      ],
    ]);
  });

  const skipped = (sessionId?: SessionId) => [
    "base run report skipped",
    {
      changeId: MESSAGE.changeId,
      projectId: MESSAGE.projectId,
      ...(sessionId && { sessionId }),
      code: "no-main-session",
    },
  ];

  test("is dropped with a warning without a main session", async () => {
    const { port, enqueued, warnings } = reports(undefined);
    await port.send(MESSAGE);
    expect(enqueued).toEqual([]);
    expect(warnings).toEqual([skipped()]);
  });

  test("is dropped with a warning when the main session is gone", async () => {
    const { port, warnings } = reports(MAIN, "session-not-found");
    expect(await port.send(MESSAGE)).toBeUndefined();
    expect(warnings).toEqual([skipped(MAIN)]);
  });

  test("rejects when it cannot be stored, so that the effect is retried", async () => {
    await expect(reports(MAIN, "invalid-input").port.send(MESSAGE)).rejects.toThrow(
      "invalid-input",
    );
  });
});

const harness = restartHarness();
const worlds: World[] = [];
afterEach(async () => {
  await harness.cleanUp();
  for (const w of worlds.splice(0)) await w.dispose();
});

/** Ends turns until the session was handed an Input holding `part`. */
const receives = (port: ScriptedAcpSessions, session: SessionId, part: string) =>
  until(async () => {
    if (port.delivered(session).some((i) => i.text.includes(part))) return true;
    const state = await port.state(session);
    if (state.ok && state.value === "running") port.finishTurn(session);
    return false;
  }, `"${part}"`);

describe("Main agent message wiring", () => {
  test("Idle agent is woken", async () => {
    const { app, port, changeId, s1 } = await harness.briefed();
    await startEffects(app);
    const changes = app.resolve(ChangesToken);
    expect((await changes.pause(changeId, "user")).ok).toBe(true);
    const before = port.delivered(s1).length;

    expect((await changes.resume(changeId, "user")).ok).toBe(true);

    await until(() => port.delivered(s1).length > before, "a turn");
    expect(port.delivered(s1).at(-1)?.text).toContain("The change was resumed.");
    await until(async () => (await stateOf(app, changeId, s1)) === "running", "running");
  });

  /** A database in which the app stopped while the base run of `form` was going. */
  async function stoppedDuringRun() {
    const w = await setup({ modules: [orchestratorMigrations] });
    worlds.push(w);
    const { changeId, requirementId } = await changeInPlan(w);
    const session = await w.app.resolve(ChangesToken).mainSession(changeId);
    if (session === undefined) throw new Error("no main session");
    const sessions = sqliteSessionRepository(w.app.resolve(StoreToken));
    await sessions.insert({
      id: session,
      projectId: w.projectId,
      subject: { kind: "change", id: changeId },
      role: "main",
      generation: 1,
      taskId: `change:${changeId}`,
      cwd: "/w",
      work: { kind: "main", phase: "plan", areas: [], ui: false },
      phaseKind: "plan",
      pack: null,
      priority: "normal",
      paused: false,
      createdAt: new Date(0),
    });
    await sessions.setState(session, "idle");
    const held = Promise.withResolvers<void>();
    w.verify.duringNextRun = () => held.promise;
    const written = await w.app.resolve(UnitsToken).writePlan(
      changeId,
      [
        {
          name: "form",
          difficulty: "low",
          covers: [requirementId],
          scenarios: [{ requirementId, name: "Over cap" }],
          files: ["src/form.ts"],
          depends: [],
          verify: VERIFY,
        },
      ],
      { actor: "agent" },
    );
    expect(written).toMatchObject({ ok: true, value: { reportFollows: true } });
    const dataDir = await mkdtemp(join(tmpdir(), "livespec-stop-"));
    const databasePath = join(dataDir, "stopped.db");
    {
      using db = new Database(w.storePath);
      db.run(`vacuum into '${databasePath}'`);
    }
    held.resolve();
    return { w, session, dataDir, databasePath };
  }

  const start = (w: World, dataDir: string, databasePath: string) =>
    composeApp(testAppConfig({ dataDir, storage: { databasePath } }), {
      home: "/home/u",
      env: {},
      input: { argv: [], env: {}, platform: "linux", home: "/home/u" },
      keychain: new InMemoryKeychain(),
      forge: () => fakeForgeAdapters(),
      git: w.git,
    });

  test("Stop during a base run", async () => {
    const { w, session, dataDir, databasePath } = await stoppedDuringRun();
    try {
      const app = await start(w, dataDir, databasePath);
      try {
        const runs = await app
          .resolve(StoreToken)
          .selectFrom("verify_runs")
          .select(["outcome", "reason"])
          .execute();
        expect(runs).toEqual([{ outcome: "cannot-run", reason: "cancelled" }]);
        const messages = async () =>
          (await app.resolve(InputQueueToken).list({ sessionId: session })).filter((i) =>
            i.idempotencyKey.startsWith("units:base-runs:"),
          );
        await until(async () => (await messages()).length > 0, "the message");
        expect((await messages()).map((i) => i.text)).toEqual([
          "The base runs of the plan have ended.\n- form: could not run (cancelled)",
        ]);
        const stored = app.resolve(StoreToken).selectFrom("unit_base_report").select("state");
        expect(await stored.execute()).toEqual([{ state: "done" }]);
        await app.resolve(UnitsToken).resumeReports();
        await app.resolve(EffectDispatcherToken).wake();
        expect(await messages()).toHaveLength(1);
      } finally {
        await app.dispose();
      }
    } finally {
      await rm(dataDir, { recursive: true, force: true });
    }
  });

  test("Stop before the runs started", async () => {
    const { w, session, dataDir, databasePath } = await stoppedDuringRun();
    try {
      {
        using db = new Database(databasePath);
        db.run("update unit_base_report set state = 'starting'");
        db.run("delete from verify_runs");
      }
      const app = await start(w, dataDir, databasePath);
      try {
        const messages = async () =>
          (await app.resolve(InputQueueToken).list({ sessionId: session })).filter((i) =>
            i.idempotencyKey.startsWith("units:base-runs:"),
          );
        await until(async () => (await messages()).length > 0, "the message");
        expect((await messages()).map((i) => i.text)).toEqual([
          "The base runs of the plan have ended.\n- form: not started",
        ]);
        const changeId = (await w.app.resolve(ChangesToken).listChanges(w.projectId))[0]?.id;
        if (changeId === undefined) throw new Error("no change");
        const gate = await app.resolve(UnitsToken).preparePlanGate(changeId);
        expect(gate.runs.length).toBeGreaterThan(0);
        expect(gate.runs.map((r) => r.state)).not.toContain("not-started");
      } finally {
        await app.dispose();
      }
    } finally {
      await rm(dataDir, { recursive: true, force: true });
    }
  });

  test("a failing step about base runs does not stop the app start", async () => {
    const { w, dataDir, databasePath } = await stoppedDuringRun();
    try {
      {
        using db = new Database(databasePath);
        db.run("update unit_base_report set state = 'starting'");
        db.run(`create trigger no_report before update on unit_base_report
          begin select raise(abort, 'stuck'); end`);
        db.run(`create trigger no_resume before insert on store_effects
          when new.kind = 'units.resume' begin select raise(abort, 'stuck'); end`);
      }
      const app = await start(w, dataDir, databasePath);
      await app.dispose();
    } finally {
      await rm(dataDir, { recursive: true, force: true });
    }
  });

  test("a message stored for a replaced main session reaches its successor", async () => {
    const { app, port, projectId, changeId, s1 } = await harness.briefed();
    await startEffects(app);
    expect((await app.resolve(ChangesToken).replaceMainSession(changeId, "user")).ok).toBe(true);
    const s2 = await holderOf(app, changeId);

    await baseRunReportsOf(
      { current: async () => s1 },
      () => app.resolve(SessionPoolToken),
      noopLogger,
    ).send({ projectId, changeId, key: MESSAGE.key, text: MESSAGE.text });

    await receives(port, s2, MESSAGE.text);
    expect(port.delivered(s1).some((i) => i.text === MESSAGE.text)).toBe(false);
  });

  test("a message stored for an ended main session reaches its successor", async () => {
    const { app, port, projectId, changeId, s1 } = await harness.briefed();
    await startEffects(app);
    port.emit(s1, { kind: "exited", code: 1 });
    await until(async () => (await stateOf(app, changeId, s1)) === "failed", "failed");

    await boundBaseRunReports(app).send({
      projectId,
      changeId,
      key: MESSAGE.key,
      text: MESSAGE.text,
    });
    expect((await app.resolve(ChangesToken).replaceMainSession(changeId, "user")).ok).toBe(true);

    await receives(port, await holderOf(app, changeId), MESSAGE.text);
  });
});
