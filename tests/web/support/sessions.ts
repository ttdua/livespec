import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { changesMigrations, sqliteChangeRepositories, type Change } from "@livespec/changes";
import {
  idOf,
  ok,
  type AgentId,
  type ChangeId,
  type CreateSessionRequest,
  type ProjectId,
  type ShapingId,
} from "@livespec/contracts";
import {
  InMemoryEventBus,
  InMemoryGit,
  ManualClock,
  noopLogger,
  noopTracer,
  ScriptedAgentSession,
  SequentialIdGenerator,
} from "@livespec/contracts/fakes";
import { decidersMigrations } from "@livespec/decider-system-one/server";
import type { Scope } from "@livespec/di";
import { docsMigrations } from "@livespec/durable-docs";
import { forgeMigrations } from "@livespec/forge";
import { forgeItemsMigrations } from "@livespec/forge-items";
import { fakeForgeAdapters } from "@livespec/forge/testing";
import { inputsMigrations } from "@livespec/inputs";
import { mcpLibraryMigrations } from "@livespec/mcp-library/server";
import { mcpMigrations } from "@livespec/mcp/server";
import { orchestratorMigrations } from "@livespec/orchestrator/server";
import { ScriptedAgentProbe, StaticModelRegistry } from "@livespec/model-pools/fakes";
import type { AgentProbe } from "@livespec/model-pools/server";
import { poolsMigrations } from "@livespec/model-pools/server";
import { installBundledPacks, packsMigrations } from "@livespec/packs";
import { projectsMigrations } from "@livespec/projects";
import { referencesMigrations } from "@livespec/references/server";
import { verifyMigrations } from "@livespec/repo-git";
import { requestsMigrations } from "@livespec/requests";
import { reviewsMigrations } from "@livespec/reviews";
import { scoutsMigrations } from "@livespec/scouts";
import { fixLoopMigrations } from "@livespec/fix-loop";
import { sqliteUnitRepositories, unitsMigrations } from "@livespec/units";
import { sessionsMigrations } from "@livespec/session-pool";
import type { AcpAgentSessions } from "@livespec/session-pool/acp";
import { passThroughSandbox, recordingScratch } from "@livespec/session-pool/fakes";
import { skillsMigrations } from "@livespec/skills/server";
import { migrateToLatest, openStore, storeMigrations } from "@livespec/store";
import { shippingMigrations } from "@livespec/shipping";
import { shapingsMigrations } from "@livespec/shapings";
import { usageMigrations } from "@livespec/usage";
import { dialogsMigrations } from "../../../apps/web/src/lib/features/dialogs/server/drafts.store.ts";
import {
  AppSettingsToken,
  ChangesToken,
  ModelPoolsToken,
  PacksToken,
  ProjectsToken,
  SessionPoolToken,
  ShapingsToken,
  type AppDatabase,
  type Store,
} from "../../../apps/web/src/lib/server/composition/tokens.ts";
import { startRequests } from "../../../apps/web/src/lib/server/composition/wire-requests.ts";
import { bindScoutEvents } from "../../../apps/web/src/lib/server/composition/wire-scouts.ts";
import { startSessions } from "../../../apps/web/src/lib/server/composition/wire-sessions.ts";
import { startShapingSessions } from "../../../apps/web/src/lib/server/composition/wire-shaping-sessions.ts";
import { wireApp, type AppAdapters } from "../../../apps/web/src/lib/server/composition/wire.ts";
import { verifyFakes } from "../composition/verify-fakes.ts";

export const SESSION_MODULES = [
  forgeMigrations,
  projectsMigrations,
  docsMigrations,
  referencesMigrations,
  forgeItemsMigrations,
  mcpMigrations,
  inputsMigrations,
  poolsMigrations,
  decidersMigrations,
  usageMigrations,
  skillsMigrations,
  packsMigrations,
  mcpLibraryMigrations,
  dialogsMigrations,
  changesMigrations,
  sessionsMigrations,
  shapingsMigrations,
  requestsMigrations,
  unitsMigrations,
  reviewsMigrations,
  scoutsMigrations,
  fixLoopMigrations,
  orchestratorMigrations,
  // The units exit check reads the Verify runs of a plan phase.
  verifyMigrations,
  shippingMigrations,
];

export const AGENT_ID = "pool-agent";
export const MODEL_ID = "acme/model-a";
const REMOTE = "https://github.com/acme/api.git";

/** The scripted agent session adapter with the disposal the composition root calls. */
export class ScriptedAcpSessions extends ScriptedAgentSession implements AcpAgentSessions {
  disposed = 0;
  async disposeAll(): Promise<void> {
    this.disposed += 1;
  }
}

/** Shared across restarts: the database file, git, skills root and ids. */
export type SessionWorld = {
  readonly dir: string;
  readonly databasePath: string;
  readonly git: InMemoryGit;
  readonly skillsRoot: string;
  readonly ids: SequentialIdGenerator;
  dispose(): Promise<void>;
};

export async function createWorld(): Promise<SessionWorld> {
  // Real path: on macOS the temp dir is a symlink, and the permission policy compares real paths.
  const dir = await realpath(await mkdtemp(join(tmpdir(), "livespec-sessions-")));
  const databasePath = join(dir, "livespec.db");
  const store = openStore<AppDatabase>(databasePath);
  try {
    await migrateToLatest(store, [storeMigrations, ...SESSION_MODULES]);
  } finally {
    await store.destroy();
  }
  const git = new InMemoryGit();
  git.createRemote(REMOTE, { "README.md": "x" });
  return {
    dir,
    databasePath,
    git,
    skillsRoot: join(dir, "skills"),
    ids: new SequentialIdGenerator(),
    async dispose() {
      // Materialised skills are read-only; make them removable.
      await Bun.$`chmod -R u+w ${dir}`.quiet().nothrow();
      await rm(dir, { recursive: true, force: true });
    },
  };
}

export type WireOptions = {
  readonly agentSessions?: AcpAgentSessions;
  readonly agentProbe?: AgentProbe;
  readonly bus?: InMemoryEventBus;
  readonly extra?: Partial<AppAdapters>;
};

/**
 * Wires the app on a new connection to the world's database and starts the session pool and the
 * request lifecycle, as
 * `composeApp` does; disposing the app closes that connection. Read-only sessions get a sandbox
 * that locks nothing, and scratch folders on disk only when `extra.dataDir` is set.
 */
export function wireSessions(world: SessionWorld, o: WireOptions = {}): Scope {
  const app = wireApp({
    bus: o.bus ?? new InMemoryEventBus(),
    store: openStore<AppDatabase>(world.databasePath),
    clock: new ManualClock(new Date("2026-12-20T10:00:00Z")),
    ids: world.ids,
    logger: noopLogger,
    tracer: noopTracer,
    forge: fakeForgeAdapters(),
    git: world.git,
    ...verifyFakes(),
    skills: { root: world.skillsRoot, home: world.dir },
    agentProbe:
      o.agentProbe ??
      new ScriptedAgentProbe({
        [AGENT_ID]: ok({ models: [{ id: MODEL_ID, thinkingLevels: ["low", "medium", "high"] }] }),
      }),
    modelRegistry: new StaticModelRegistry([]),
    ...(o.agentSessions === undefined ? {} : { agentSessions: o.agentSessions }),
    agentSandbox: passThroughSandbox(),
    ...(o.extra?.dataDir === undefined ? { sessionScratch: recordingScratch() } : {}),
    ...o.extra,
  });
  bindScoutEvents(app);
  startSessions(app);
  startRequests(app);
  const started = startShapingSessions(app);
  // A start pass failing is not this helper's concern; callers wait for the result with `shapingStartOf`.
  started.catch(() => undefined);
  shapingStarts.set(app, started);
  return app;
}

const shapingStarts = new WeakMap<Scope, Promise<void>>();

/** Resolves when the Shaping start step of `wireSessions` has finished. */
export const shapingStartOf = (app: Scope): Promise<void> =>
  shapingStarts.get(app) ?? Promise.resolve();

/** Opens a Shaping with one issue source; returns its id. */
export async function openShaping(
  app: Scope,
  projectId: ProjectId,
  input: { title?: string; number?: number; content?: string; tags?: readonly string[] } = {},
): Promise<ShapingId> {
  const opened = await app.resolve(ShapingsToken).open(
    {
      projectId,
      title: input.title ?? "Cap",
      sources: [
        {
          kind: "issue",
          number: input.number ?? 12,
          version: "v1",
          title: "Per-IP cap",
          ...(input.content === undefined ? {} : { content: input.content }),
          ...(input.tags === undefined ? {} : { tags: input.tags }),
        },
      ],
    },
    "user",
  );
  if (!opened.ok) throw new Error(`open shaping: ${opened.error.code}`);
  return opened.value.id;
}

/** The sessions the pool lists for the Shaping, creation order. */
export const shapingSessionsOf = (app: Scope, shapingId: ShapingId) =>
  app.resolve(SessionPoolToken).listSessions({ shapingId });

/**
 * Seeds app settings, the bundled pack, one project whose clone exists, and a checked pool agent
 * with one enabled model. The world's store keeps it across a restart.
 */
export async function seedProject(
  world: SessionWorld,
  app: Scope,
  agent: { command: string; args?: readonly string[]; breaksCache?: boolean } = {
    command: "agent-a",
  },
): Promise<{ projectId: ProjectId; agentId: AgentId }> {
  await app.resolve(AppSettingsToken).ensure(world.dir);
  await installBundledPacks(app.resolve(PacksToken));
  const added = await app.resolve(ProjectsToken).add({
    repo: { forge: "github", host: "github.com", owner: "acme", name: "api" },
    integrationBranch: "main",
    connection: "conn-1",
    orchestratorModel: { agentId: "a", modelId: "m" },
  });
  if (!added.ok) throw new Error(`project: ${added.error.code}`);
  // Opening a project clones it; here the fake git gets the clone directly.
  const cloned = await world.git.clone(REMOTE, added.value.clonePath);
  if (!cloned.ok) throw new Error(`clone: ${cloned.error.code}`);
  // The fake git writes nothing to disk; a real agent process needs its cwd to exist.
  await mkdir(changeWorktreeOf(world), { recursive: true });
  const pools = app.resolve(ModelPoolsToken);
  const created = await pools.addAgent({
    id: AGENT_ID,
    command: agent.command,
    args: agent.args ?? [],
    skillDelivery: "flag",
    sessionLimit: 4,
  });
  if (!created.ok) throw new Error(`agent: ${created.error.code}`);
  const agentId = created.value.id;
  const checked = await pools.checkAgent(agentId);
  if (!checked.ok || !checked.value.ok) throw new Error("agent check failed");
  const edited = await pools.editModel(
    { agentId, modelId: MODEL_ID },
    {
      enabled: true,
      tier: "deep",
      scores: { writing: 0.8, planning: 0.8, specification: 0.8, investigation: 0.8 },
      ...(agent.breaksCache === undefined ? {} : { breaksCache: agent.breaksCache }),
    },
  );
  if (!edited.ok) throw new Error(`model: ${edited.error.code}`);
  return { projectId: added.value.id, agentId };
}

/** Where the change `per-ip-cap` of the seeded project is opened. */
export const changeWorktreeOf = (world: SessionWorld): string =>
  join(world.dir, "ls_projects", "acme", "api", ".worktrees", "per-ip-cap");

/** The state of a change in its build phase. */
export const STARTED: Extract<Change["state"], { stage: "started" }> = {
  stage: "started",
  pin: { packId: "agent-skills", versionId: "v1", number: 1 },
  phase: { phaseId: "build", kind: "build", iteration: 1 },
  paused: false,
  sessionGeneration: 1,
  startedAt: new Date("2026-12-20T09:00:00Z"),
  changeIterations: 0,
  leftPlan: true,
  phaseIterations: {},
};

/** Stores a change without its service, so nothing opens a session for it; returns its id. */
export async function seedChange(
  store: Store,
  projectId: ProjectId,
  id: string,
  state: Change["state"] = STARTED,
): Promise<ChangeId> {
  const changeId = idOf("change", id);
  await sqliteChangeRepositories(store).insert({
    id: changeId,
    projectId,
    name: id,
    createdAt: new Date("2026-12-20T09:00:00Z"),
    priority: "normal",
    dependsOn: [],
    context: { summary: "s", references: [], notes: [] },
    state,
    version: 1,
  });
  return changeId;
}

/** Creates and starts a change; returns its id. */
export async function startChange(
  app: Scope,
  projectId: ProjectId,
  beforeStart?: (changeId: ChangeId) => Promise<void>,
): Promise<ChangeId> {
  const changes = app.resolve(ChangesToken);
  const created = await changes.create(
    { projectId, base: "per-ip-cap", context: { summary: "Cap per IP" } },
    "user",
  );
  if (!created.ok) throw new Error(`create: ${created.error.code}`);
  await beforeStart?.(created.value.id);
  const started = await changes.start(created.value.id, "user");
  if (!started.ok) throw new Error(`start: ${started.error.code}`);
  return created.value.id;
}

/** The main session the change stored, if any. */
export async function mainSessionOf(app: Scope, changeId: ChangeId) {
  const change = await app.resolve(ChangesToken).get(changeId);
  if (!change.ok || change.value.state.stage !== "started") return undefined;
  return change.value.state.mainSession;
}

/** The bearer token the pool gave the session's `livespec` MCP server. */
export function bearerOf(request: CreateSessionRequest | undefined): string {
  const server = request?.mcpServers.find((s) => s.name === "livespec");
  const header = server?.transport === "http" ? server.headers?.Authorization : undefined;
  if (header === undefined) throw new Error("no livespec bearer");
  return header.slice("Bearer ".length);
}

/** Polls until `predicate` holds, a bounded number of event-loop turns. */
export async function until(
  predicate: () => boolean | Promise<boolean>,
  what = "condition",
  tries = 600,
): Promise<void> {
  for (let i = 0; i < tries; i++) {
    if (await predicate()) return;
    await Bun.sleep(5);
  }
  throw new Error(`${what} not reached`);
}

export const agentIdOf = (id: string): AgentId => idOf("agent", id);

/** Writes one unit of the change; `riskFiles` reads units only and the unit tables have no foreign key. */
export async function seedInlineUnit(
  world: SessionWorld,
  changeId: ChangeId,
  unit: {
    name: string;
    files: readonly string[];
    buildMode?: "inline" | "subagent";
    dropped?: boolean;
  },
): Promise<void> {
  const store = openStore<AppDatabase>(world.databasePath);
  try {
    await sqliteUnitRepositories(store).putUnits([
      {
        id: idOf("unit", `unit-${unit.name}`),
        changeId,
        name: unit.name,
        position: 0,
        contract: {
          covers: [],
          scenarios: [],
          files: unit.files,
          depends: [],
          verify: "bun test",
        },
        classification: {
          difficulty: "low",
          tags: [],
          buildMode: unit.buildMode ?? "inline",
          buildModeBy: "user",
        },
        digest: "d",
        dropped: unit.dropped ?? false,
        budgetFrom: 0,
      },
    ]);
  } finally {
    await store.destroy();
  }
}

/** A System One `answers` response: effort mass on the first level, both risks as given. */
export function systemOneAnswer(a: {
  model: string;
  effortProbabilities: readonly [number, number, number];
  risk: number;
}): Response {
  const score = (p: readonly number[]) => ({
    type: "score",
    probabilities: Object.fromEntries(p.map((v, i) => [String(i), v])),
  });
  return Response.json({
    answers: {
      tier: score([0, 0, 1]),
      model: { type: "choice", choice: a.model },
      effort: score(a.effortProbabilities),
      "risk:irreversible": { type: "noul", noul: a.risk },
      "risk:security": { type: "noul", noul: a.risk },
    },
  });
}
