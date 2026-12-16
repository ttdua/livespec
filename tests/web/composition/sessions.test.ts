import { afterEach, describe, expect, test } from "bun:test";
import { idOf, type SessionId } from "@livespec/contracts";
import type { Scope } from "@livespec/di";
import {
  AppSettingsToken,
  DeciderListToken,
  McpOriginToken,
  ModelPoolsToken,
  SessionPoolToken,
  SessionTokensToken,
} from "../../../apps/web/src/lib/server/composition/tokens.ts";
import {
  bearerOf,
  changeWorktreeOf,
  createWorld,
  MODEL_ID,
  mainSessionOf,
  ScriptedAcpSessions,
  seedInlineUnit,
  seedProject,
  startChange,
  systemOneAnswer,
  until,
  wireSessions,
  type SessionWorld,
} from "../support/sessions.ts";

const ORIGIN = "http://127.0.0.1:4321";

let world: SessionWorld | undefined;
const apps: Scope[] = [];
afterEach(async () => {
  for (const app of apps.splice(0)) await app.dispose().catch(() => undefined);
  await world?.dispose();
  world = undefined;
});

async function open(w: SessionWorld, port: ScriptedAcpSessions) {
  const app = wireSessions(w, { agentSessions: port });
  apps.push(app);
  return app;
}

const stateOf = async (app: Scope, changeId: Parameters<typeof mainSessionOf>[1], id: SessionId) =>
  (await app.resolve(SessionPoolToken).listSessions({ changeId })).find((s) => s.id === id)?.state;

/** Starts a change whose main session reaches `idle` on the scripted adapter. */
async function liveMainSession(w: SessionWorld, port: ScriptedAcpSessions) {
  const app = await open(w, port);
  const { projectId } = await seedProject(w, app);
  app.resolve(McpOriginToken).set(ORIGIN);
  const changeId = await startChange(app, projectId);
  const session = await mainSessionOf(app, changeId);
  if (session === undefined) throw new Error("no main session stored");
  // The change's context Input wakes the session; finish its turn so it is idle again.
  await until(async () => port.delivered(session).length > 0, "context delivered", 2000);
  port.finishTurn(session);
  // Start also sends the first phase entry; it wakes the idle session for a second turn.
  await until(async () => port.delivered(session).length > 1, "phase entry delivered", 2000);
  port.finishTurn(session);
  await until(async () => (await stateOf(app, changeId, session)) === "idle", "idle session", 2000);
  return { app, changeId, session };
}

describe("session pool composition", () => {
  test("Started change gets a main session", async () => {
    world = await createWorld();
    const port = new ScriptedAcpSessions();
    const w = world;
    const { app, changeId, session } = await liveMainSession(w, port);
    const listed = await app.resolve(SessionPoolToken).listSessions({ changeId });
    expect(listed.map((s) => [s.id, s.role])).toEqual([[session, "main"]]);
    const request = port.requestOf(session);
    expect(request?.cwd).toBe(changeWorktreeOf(w));
    expect(request?.mcpServers.some((s) => s.name === "livespec")).toBe(true);
  });

  test("Recovery waits for the origin", async () => {
    world = await createWorld();
    const first = new ScriptedAcpSessions();
    const { app, session } = await liveMainSession(world, first);
    apps.splice(apps.indexOf(app), 1);
    await app.dispose();

    const port = new ScriptedAcpSessions();
    const resumes: SessionId[] = [];
    const resume = port.resume.bind(port);
    port.resume = async (req) => {
      resumes.push(req.sessionId);
      return resume(req);
    };
    const restarted = await open(world, port);
    await Bun.sleep(30);
    expect(resumes).toEqual([]);
    restarted.resolve(McpOriginToken).set(ORIGIN);
    await until(() => resumes.length > 0, "resume");
    await Bun.sleep(20);
    expect(resumes).toEqual([session]);
  });

  test("Disposal keeps sessions resumable", async () => {
    world = await createWorld();
    const port = new ScriptedAcpSessions();
    const { app, changeId, session } = await liveMainSession(world, port);
    const tokens = app.resolve(SessionTokensToken);
    const bearer = bearerOf(port.requestOf(session));
    expect(tokens.resolve(bearer)?.sessionId).toBe(session);
    apps.splice(apps.indexOf(app), 1);
    await app.dispose();
    expect(port.disposed).toBe(1);
    const reopened = await open(world, new ScriptedAcpSessions());
    expect(await stateOf(reopened, changeId, session)).toBe("idle");
    expect(tokens.resolve(bearer)).toBeUndefined();
  });

  test("Changed app setting reaches the next decision", async () => {
    world = await createWorld();
    const payloads: string[] = [];
    const app = wireSessions(world, {
      agentSessions: new ScriptedAcpSessions(),
      extra: {
        env: { DECIDER_KEY: "key" },
        systemOneTransport: {
          fetch: async (_url, init) => {
            payloads.push(typeof init.body === "string" ? init.body : "");
            return new Response("{}", { status: 500 });
          },
        },
      },
    });
    apps.push(app);
    const { projectId, agentId } = await seedProject(world, app, { command: "claude-agent-acp" });
    // A reviewer is offered broad-tier models only.
    await app
      .resolve(ModelPoolsToken)
      .editModel({ agentId, modelId: MODEL_ID }, { tier: "broad", scores: { verification: 0.8 } });
    const added = await app.resolve(DeciderListToken).addEntry({
      id: "e1",
      url: "https://decider.example.test/v1",
      model: "m",
      keyEnv: "DECIDER_KEY",
      timeoutMs: 1000,
    });
    expect(added.ok).toBe(true);
    app.resolve(McpOriginToken).set(ORIGIN);
    const settings = app.resolve(AppSettingsToken);
    const current = await settings.get();
    const changed = await settings.change(current.version, { reviewerIndependence: true });
    expect(changed.ok).toBe(true);
    const opened = await app.resolve(SessionPoolToken).open({
      projectId,
      subject: { kind: "change", id: idOf("change", "change-1") },
      role: "reviewer",
      cwd: changeWorktreeOf(world),
      work: {
        kind: "reviewer",
        persona: "security",
        implementerModel: { agentId: idOf("agent", "other"), modelId: "m" },
      },
      taskId: "task-1",
    });
    expect(opened.ok).toBe(true);
    await until(() => payloads.length > 0, "decider call");
    expect(payloads[0]).toContain('"reviewerIndependence":true');
  });

  /** The effort the main session was created with, deciding with all mass on `low`. */
  async function mainEffort(
    seed?: Parameters<typeof seedInlineUnit> extends [unknown, unknown, infer U] ? U : never,
  ) {
    world = await createWorld();
    const port = new ScriptedAcpSessions();
    const app = wireSessions(world, {
      agentSessions: port,
      extra: {
        env: { DECIDER_KEY: "key" },
        systemOneTransport: {
          fetch: async () =>
            systemOneAnswer({
              model: `pool-agent/${MODEL_ID}`,
              effortProbabilities: [1, 0, 0],
              risk: 0.05,
            }),
        },
      },
    });
    apps.push(app);
    const { projectId } = await seedProject(world, app);
    const w = world;
    await app.resolve(DeciderListToken).addEntry({
      id: "e1",
      url: "https://decider.example.test/v1",
      model: "m",
      keyEnv: "DECIDER_KEY",
      timeoutMs: 1000,
    });
    app.resolve(McpOriginToken).set(ORIGIN);
    const changeId = await startChange(app, projectId, async (id) => {
      if (seed !== undefined) await seedInlineUnit(w, id, seed);
    });
    const session = await mainSessionOf(app, changeId);
    if (session === undefined) throw new Error("no main session stored");
    await until(() => port.requestOf(session) !== undefined, "main session created");
    return port.requestOf(session)?.effort;
  }

  test("Acceptance: migration unit is never below high", async () => {
    expect(await mainEffort({ name: "m", files: ["db/migrations/002_add.ts"] })).toBe("high");
  });

  test("Subagent units are not counted", async () => {
    expect(
      await mainEffort({ name: "m", files: ["db/migrations/002_add.ts"], buildMode: "subagent" }),
    ).toBe("low");
  });

  test("Dropped unit is not counted", async () => {
    expect(
      await mainEffort({ name: "m", files: ["db/migrations/002_add.ts"], dropped: true }),
    ).toBe("low");
  });

  test("Acceptance: copy fix can be low", async () => {
    expect(await mainEffort()).toBe("low");
  });
});
