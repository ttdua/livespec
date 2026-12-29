import { afterEach, describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { idOf, type SessionId } from "@livespec/contracts";
import type { Scope } from "@livespec/di";
import { profileFor } from "@livespec/session-pool";
import { passThroughSandbox, type PassThroughSandbox } from "@livespec/session-pool/fakes";
import { fakeAcpAgentCommand, linkFakeAgent } from "@livespec/session-pool/testing";
import {
  AppSettingsToken,
  DeciderListToken,
  McpOriginToken,
  ModelPoolsToken,
  ProjectsToken,
  SessionPoolToken,
  SessionTokensToken,
  StoreToken,
} from "../../../apps/web/src/lib/server/composition/tokens.ts";
import {
  bearerOf,
  changeWorktreeOf,
  createWorld,
  MODEL_ID,
  mainSessionOf,
  ScriptedAcpSessions,
  seedChange,
  seedInlineUnit,
  seedProject,
  startChange,
  systemOneAnswer,
  until,
  wireSessions,
  type SessionWorld,
} from "../support/sessions.ts";
import { gitSync, isolatedGitEnv } from "../../../packages/repo-git/tests/support/temp.ts";

const ORIGIN = "http://127.0.0.1:4321";

let world: SessionWorld | undefined;
const apps: Scope[] = [];
afterEach(async () => {
  for (const app of apps.splice(0)) await app.dispose().catch(() => undefined);
  await world?.dispose();
  world = undefined;
});

/**
 * Makes `worktree` a real git worktree of a clone beside it, ignoring `target/` and `gen/`; the
 * answer runs git in it, without the host's git configuration.
 */
async function gitWorktreeAt(worktree: string, home: string) {
  const clone = dirname(dirname(worktree));
  const env = isolatedGitEnv(home);
  await rm(worktree, { recursive: true, force: true });
  await mkdir(clone, { recursive: true });
  gitSync(clone, env, "init", "-q", "--initial-branch=main");
  await writeFile(join(clone, ".gitignore"), "target/\ngen/\n.worktrees/\n");
  gitSync(clone, env, "add", "-A");
  gitSync(clone, env, "commit", "-q", "-m", "seed");
  gitSync(clone, env, "worktree", "add", "-q", "-b", "livespec/per-ip-cap", worktree);
  return (...args: string[]) => gitSync(worktree, env, ...args);
}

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

describe("read-only sessions in the app", () => {
  /** The app on a real data directory, with a scout session opened in the change worktree. */
  async function openScout(o: {
    port?: ScriptedAcpSessions;
    sandbox?: PassThroughSandbox;
    agent?: { command: string; args: readonly string[] };
    beforeOpen?: (app: Scope) => Promise<void>;
  }) {
    const w = await createWorld();
    world = w;
    const dataDir = join(w.dir, "data dir");
    await mkdir(dataDir);
    const app = wireSessions(w, {
      ...(o.port === undefined ? {} : { agentSessions: o.port }),
      extra: { dataDir, ...(o.sandbox === undefined ? {} : { agentSandbox: o.sandbox }) },
    });
    apps.push(app);
    const agent = o.agent ?? { command: "claude-agent-acp", args: [] };
    const { projectId, agentId } = await seedProject(w, app, agent);
    await app.resolve(ModelPoolsToken).editModel({ agentId, modelId: MODEL_ID }, { tier: "basic" });
    await o.beforeOpen?.(app);
    app.resolve(McpOriginToken).set(ORIGIN);
    const changeId = await seedChange(app.resolve(StoreToken), projectId, "change-1");
    const opened = await app.resolve(SessionPoolToken).open({
      projectId,
      subject: { kind: "change", id: changeId },
      role: "scout",
      cwd: changeWorktreeOf(w),
      work: { kind: "scout" },
      taskId: "task-1",
    });
    if (!opened.ok) throw new Error(opened.error.code);
    await until(async () => (await stateOf(app, changeId, opened.value)) === "idle", "idle scout");
    return { app, id: opened.value, dataDir, projectsRoot: join(w.dir, "ls_projects") };
  }

  test("A scout is locked in, with a scratch folder that goes with its session", async () => {
    const port = new ScriptedAcpSessions();
    const { app, id, dataDir, projectsRoot } = await openScout({ port });
    const confinement = port.requestOf(id)?.confinement;
    if (confinement === undefined) throw new Error("no confinement");
    expect(confinement.lockedPaths.toSorted()).toEqual([dataDir, projectsRoot].toSorted());
    expect(confinement.scratch.startsWith(`${projectsRoot}/.livespec/`)).toBe(true);
    expect((await stat(confinement.tmp)).isDirectory()).toBe(true);
    await app.resolve(SessionPoolToken).close(id);
    apps.splice(apps.indexOf(app), 1);
    await app.dispose();
    expect(existsSync(confinement.scratch)).toBe(false);
  });

  test("A reviewer works in the worktree with its build folders and caches opened", async () => {
    const port = new ScriptedAcpSessions();
    const w = await createWorld();
    world = w;
    const dataDir = join(w.dir, "data dir");
    await mkdir(dataDir);
    const app = wireSessions(w, { agentSessions: port, extra: { dataDir } });
    apps.push(app);
    const { projectId, agentId } = await seedProject(w, app, {
      command: "claude-agent-acp",
      args: [],
    });
    await app.resolve(ModelPoolsToken).editModel({ agentId, modelId: MODEL_ID }, { tier: "broad" });
    const projects = app.resolve(ProjectsToken);
    const project = await projects.get(projectId);
    if (!project.ok) throw new Error(project.error.code);
    const saved = await projects.changeSettings(projectId, project.value.settings.version, {
      writableFolders: ["gen"],
    });
    if (!saved.ok) throw new Error(saved.error.code);
    const worktree = changeWorktreeOf(w);
    const git = await gitWorktreeAt(worktree, w.dir);
    await mkdir(join(w.dir, ".npm"));
    const status = git("status", "--porcelain", "--ignored");

    app.resolve(McpOriginToken).set(ORIGIN);
    const changeId = await seedChange(app.resolve(StoreToken), projectId, "change-1");
    const opened = await app.resolve(SessionPoolToken).open({
      projectId,
      subject: { kind: "change", id: changeId },
      role: "reviewer",
      cwd: worktree,
      work: { kind: "reviewer", persona: "security" },
      taskId: "task-1",
    });
    if (!opened.ok) throw new Error(opened.error.code);
    await until(async () => (await stateOf(app, changeId, opened.value)) === "idle", "reviewer");

    const request = port.requestOf(opened.value);
    expect(request?.cwd).toBe(worktree);
    expect(request?.confinement?.writablePaths.toSorted()).toEqual(
      [join(w.dir, ".npm"), join(worktree, "gen"), join(worktree, "target")].toSorted(),
    );
    expect(request?.confinement?.writableFiles).toEqual([]);
    expect(git("status", "--porcelain", "--ignored")).toBe(status);
  });

  test("Project under an earlier root", async () => {
    const port = new ScriptedAcpSessions();
    let newRoot = "";
    const { id, dataDir, projectsRoot } = await openScout({
      port,
      async beforeOpen(app) {
        newRoot = join(world?.dir ?? "", "new_root");
        await mkdir(newRoot);
        const settings = app.resolve(AppSettingsToken);
        const { version } = await settings.get();
        const changed = await settings.change(version, { projectsRoot: newRoot });
        if (!changed.ok) throw new Error(changed.error.code);
      },
    });
    const locked = port.requestOf(id)?.confinement?.lockedPaths ?? [];
    expect(locked.toSorted()).toEqual([dataDir, projectsRoot, newRoot].toSorted());
  });

  test("Pool and adapter use the same sandbox", async () => {
    const sandbox = passThroughSandbox();
    const agentDir = await mkdtemp(join(tmpdir(), "livespec-agent-"));
    try {
      const scenario = join(agentDir, "scenario.json");
      const configOptions = [
        { id: "model", category: "model", current: MODEL_ID, values: [MODEL_ID] },
        {
          id: "level",
          category: "thought_level",
          current: "medium",
          values: ["low", "medium", "high"],
        },
      ];
      await writeFile(
        scenario,
        JSON.stringify({ record: join(agentDir, "record.jsonl"), configOptions }),
      );
      const { args } = fakeAcpAgentCommand(scenario);
      const command = await linkFakeAgent(agentDir, "pi-acp");
      const { projectsRoot, dataDir } = await openScout({ sandbox, agent: { command, args } });
      expect(sandbox.wrapped[0]?.access).toEqual(
        profileFor({ command, args }).sandboxAccess(MODEL_ID),
      );
      expect(sandbox.checks).toBeGreaterThan(0);
      expect(sandbox.wrapped.map((w) => w.confinement.lockedPaths.toSorted())).toEqual([
        [dataDir, projectsRoot].toSorted(),
      ]);
    } finally {
      for (const app of apps.splice(0)) await app.dispose();
      await rm(agentDir, { recursive: true, force: true });
    }
  });
});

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

  test("Forge token is redacted", async () => {
    world = await createWorld();
    const port = new ScriptedAcpSessions();
    const known: string[] = [];
    const app = wireSessions(world, { agentSessions: port, extra: { knownSecrets: () => known } });
    apps.push(app);
    const { projectId } = await seedProject(world, app);
    app.resolve(McpOriginToken).set(ORIGIN);
    const changeId = await startChange(app, projectId);
    const session = await mainSessionOf(app, changeId);
    if (session === undefined) throw new Error("no main session stored");
    await until(() => port.delivered(session).length > 0, "context delivered");
    // A forge token becomes known only when it is first used.
    known.push("ghp_forge-token");
    port.emit(session, {
      kind: "tool-call",
      name: "gh auth token",
      status: "completed",
      output: "ghp_forge-token",
    });
    const pool = app.resolve(SessionPoolToken);
    const rows = async () => pool.latestActivity(session, { limit: 50 });
    await until(async () => (await rows()).some((r) => r.summary !== undefined), "tool row");
    const row = (await rows()).find((r) => r.summary !== undefined);
    expect((await pool.activityDetail(session, row?.seq ?? 0))?.output?.text).toBe("[redacted]");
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
    const changeId = await seedChange(app.resolve(StoreToken), projectId, "change-1");
    const opened = await app.resolve(SessionPoolToken).open({
      projectId,
      subject: { kind: "change", id: changeId },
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
