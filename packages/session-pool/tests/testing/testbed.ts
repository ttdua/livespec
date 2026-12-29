import {
  idOf,
  type AgentId,
  type DeciderPort,
  type Effort,
  type EmptyTier,
  type LogFields,
  type Logger,
  type ModelRef,
  type ProjectId,
  type SessionRole,
  type Span,
  type SpanAttributes,
  type Tracer,
} from "@livespec/contracts";
import {
  InMemoryEventBus,
  InMemoryUsage,
  ManualClock,
  ScriptedAgentSession,
  ScriptedDecider,
  SequentialIdGenerator,
  noopLogger,
} from "@livespec/contracts/fakes";
import { createDeciderList } from "@livespec/decider-system-one/server";
import { memoryDeciderStore } from "@livespec/decider-system-one/fakes";
import {
  createInputDelivery,
  createInputQueue,
  inputsMigrations,
  sqliteInputsRepositories,
  type InputsDb,
} from "@livespec/inputs";
import { createSessionTokens } from "@livespec/mcp";
import type { RuntimeReport, SessionPlan } from "@livespec/mcp-library";
import {
  InMemoryPoolsRepository,
  inMemoryCredentialStore,
  ScriptedAgentProbe,
  scriptedProviderCatalog,
  StaticModelRegistry,
  staticBuiltinCatalog,
  staticModelUsage,
} from "@livespec/model-pools/fakes";
import type { AgentProbe } from "@livespec/model-pools/server";
import { createModelPools } from "@livespec/model-pools/server";
import type { WorkerAgent, WorkerModel } from "@livespec/model-pools";
import type { PreparedSession } from "@livespec/skills";
import { createTestStore, type TestStore } from "@livespec/store/testing";
import type { DeciderStore } from "@livespec/decider-system-one/server";
import type { SessionTokens } from "@livespec/mcp";
import { ok, type ModelTier, type ProjectMode } from "@livespec/contracts";
import { profileFor } from "../../src/domain/profiles.ts";
import {
  inMemorySessionRepository,
  passThroughSandbox,
  recordingScratch,
  type PassThroughSandbox,
  type RecordingScratch,
} from "../fakes/index.ts";
import type { PoolTimers, SessionPoolDeps } from "../../src/server/deps.ts";
import { createMcpOrigin } from "../../src/server/origin.ts";
import { createSessionPool } from "../../src/server/pool.ts";
import { FakeChangeProgress } from "./fake-change-progress.ts";
import {
  sessionsMigrations,
  type SessionRepository,
  type SessionsTables,
} from "../../src/store/index.ts";
import { sqliteSessionRepository } from "../../src/store/index.ts";
import type { OutboxTables } from "@livespec/store";

export type RecordedSpan = { name: string; attributes: Record<string, string | number | boolean> };
export type RecordedLog = { level: string; msg: string; fields?: LogFields };

export function recordingTracer(): Tracer & { spans: RecordedSpan[] } {
  const spans: RecordedSpan[] = [];
  return {
    spans,
    span<T>(name: string, fn: (span: Span) => T, attributes?: SpanAttributes): T {
      const rec: RecordedSpan = { name, attributes: { ...attributes } };
      spans.push(rec);
      return fn({
        setAttribute: (k, v) => {
          rec.attributes[k] = v;
        },
        recordError: () => {},
      });
    },
  };
}

export function recordingLogger(): Logger & { logs: RecordedLog[] } {
  const logs: RecordedLog[] = [];
  const at =
    (level: string) =>
    (msg: string, fields?: LogFields): void => {
      logs.push({ level, msg, ...(fields === undefined ? {} : { fields }) });
    };
  const logger: Logger & { logs: RecordedLog[] } = {
    ...noopLogger,
    logs,
    debug: at("debug"),
    info: at("info"),
    warn: at("warn"),
    error: at("error"),
    child: () => logger,
  };
  return logger;
}

/** Timers that fire only through `tick`. */
export type ManualTimers = PoolTimers & { tick(ms: number): void; pending(): number };

export function manualTimers(): ManualTimers {
  let now = 0;
  const waiting = new Set<{ at: number; f: () => void }>();
  return {
    after(ms, f) {
      const entry = { at: now + ms, f };
      waiting.add(entry);
      return { cancel: () => void waiting.delete(entry) };
    },
    tick(ms) {
      now += ms;
      for (const t of [...waiting].toSorted((a, b) => a.at - b.at)) {
        if (t.at <= now && waiting.delete(t)) t.f();
      }
    },
    pending: () => waiting.size,
  };
}

export const PROJECT: ProjectId = idOf("project", "project-1");
export const AGENT: AgentId = idOf("agent", "agent-a");
export const ORIGIN = "http://127.0.0.1:4321";

export const modelRef = (modelId: string, agentId: AgentId = AGENT): ModelRef => ({
  agentId,
  modelId,
});

const POOL_SCORES = {
  investigation: 0.8,
  specification: 0.8,
  planning: 0.8,
  writing: 0.8,
  verification: 0.8,
  backend: 0.8,
  frontend: 0.8,
};

export type Shared = {
  readonly store: TestStore<OutboxTables & SessionsTables & InputsDb>;
  readonly clock: ManualClock;
  readonly ids: SequentialIdGenerator;
  readonly bus: InMemoryEventBus;
  readonly port: ScriptedAgentSession;
  readonly sandbox: PassThroughSandbox;
  readonly scratch: RecordingScratch;
  readonly repo: SessionRepository;
  readonly usage: InMemoryUsage;
  readonly poolsRepo: InMemoryPoolsRepository;
  readonly deciderStore: DeciderStore;
  readonly decider: ScriptedDecider;
  readonly tokens: SessionTokens;
};

export type BedOptions = {
  readonly totalSessions?: number;
  /** Answers agent checks; the default knows no agent. */
  readonly probe?: AgentProbe;
  readonly agent?: Partial<WorkerAgent>;
  /** Agents to register (default: one `pi-acp` agent); each gets every model. */
  readonly agents?: readonly { id: string; command: string }[];
  readonly models?: readonly {
    id: string;
    levels?: readonly string[];
    breaksCache?: boolean;
    tier?: ModelTier;
    sessionLimit?: number;
  }[];
  /** Tier of models without their own `tier`. `basic` is the cut tier of scout work, `deep` of main work. */
  readonly tier?: ModelTier;
  readonly originSet?: boolean;
  /** Project settings the launch reads; unset fields keep `standard`, no frontier, `emptyTier` `up`. */
  readonly settings?: {
    readonly mode?: ProjectMode;
    readonly frontier?: boolean;
    readonly emptyTier?: EmptyTier;
  };
  /** App setting the launch reads; a function may reject. Change it with `setReviewerIndependence`. */
  readonly reviewerIndependence?: boolean | (() => Promise<boolean>);
  /** Replaces the rules called on a launch (see `SessionPoolDeps.sessionRules`). */
  readonly sessionRules?: SessionPoolDeps["sessionRules"];
  /** Files the main session's risk signals come from; defaults to none. */
  readonly riskFiles?: SessionPoolDeps["riskFiles"];
  /** The app's known secrets; defaults to none. */
  readonly knownSecrets?: SessionPoolDeps["knownSecrets"];
  /** Resolves working directories; defaults to the path as given. */
  readonly paths?: SessionPoolDeps["paths"];
  readonly sqlite?: boolean;
  /** Whether the work of a session is open; defaults to always. */
  readonly openWork?: SessionPoolDeps["openWork"];
  /** Share the store, agent port and ids of an earlier bed (its `shared`) to simulate a restart. */
  readonly continueFrom?: Shared;
};

const emptyPlan: SessionPlan = { mcpServers: [], tools: [], excludeTools: [], skipped: [] };
const emptyPrepared = (sessionId: string): PreparedSession => ({
  record: {
    sessionId: idOf("session", sessionId),
    projectId: PROJECT,
    agentId: AGENT,
    role: "implementer",
    phaseKind: null,
    packVersionId: null,
    method: "flag",
    worktreeDir: null,
    createdAt: new Date(0),
    items: [],
    warnings: [],
  },
  skillPaths: [],
  links: [],
  inlineText: "",
});

/** The pool over scripted collaborators; every fake it uses is reachable from the bed. */
export async function createBed(options: BedOptions = {}) {
  const prior = options.continueFrom;
  const store =
    prior?.store ??
    (await createTestStore<OutboxTables & SessionsTables & InputsDb>({
      modules: [inputsMigrations, sessionsMigrations],
    }));
  const clock = prior?.clock ?? new ManualClock(new Date("2026-12-15T10:00:00Z"));
  const ids = prior?.ids ?? new SequentialIdGenerator();
  const bus = prior?.bus ?? new InMemoryEventBus();
  const logger = recordingLogger();
  const tracer = recordingTracer();
  const port = prior?.port ?? new ScriptedAgentSession();
  const sandbox = prior?.sandbox ?? passThroughSandbox();
  const scratch = prior?.scratch ?? recordingScratch();
  const repo =
    prior?.repo ??
    (options.sqlite === true ? sqliteSessionRepository(store.db) : inMemorySessionRepository());
  const timers = manualTimers();
  const usage = prior?.usage ?? new InMemoryUsage();

  const poolsRepo = prior?.poolsRepo ?? new InMemoryPoolsRepository();
  let limits = { totalSessions: options.totalSessions ?? 4, shapingSessions: 2 };
  const pools = createModelPools({
    repo: poolsRepo,
    probe: options.probe ?? new ScriptedAgentProbe({}),
    registry: new StaticModelRegistry([]),
    limits: async () => limits,
    clock,
    logger,
    tracer,
    bus,
    ids,
    credentials: inMemoryCredentialStore(),
    catalog: scriptedProviderCatalog({ ok: true, value: [] }),
    usage: staticModelUsage(),
    builtin: staticBuiltinCatalog([]),
  });
  if (prior === undefined) {
    const agents: readonly { id: string; command: string }[] = options.agents ?? [
      { id: AGENT, command: "pi-acp" },
    ];
    for (const a of agents) {
      await poolsRepo.insertAgent({
        id: idOf("agent", a.id),
        command: a.command,
        args: [],
        skillDelivery: "flag",
        sessionLimit: 8,
        enabled: true,
        lastCheck: { ok: true, at: clock.now() },
        ...options.agent,
      });
    }
    const models = options.models ?? [{ id: "model-a" }];
    await poolsRepo.saveModels(
      agents.flatMap((a) =>
        models.map((m): WorkerModel => ({
          ref: modelRef(m.id, idOf("agent", a.id)),
          enabled: true,
          available: true,
          thinkingLevels: m.levels ?? ["low", "medium", "high", "xhigh"],
          tier: m.tier ?? options.tier ?? "basic",
          scores: POOL_SCORES,
          cost: { input: 1, output: 4 },
          ...(m.breaksCache === undefined ? {} : { breaksCache: m.breaksCache }),
          ...(m.sessionLimit === undefined ? {} : { sessionLimit: m.sessionLimit }),
        })),
      ),
    );
  }

  const deciderStore = prior?.deciderStore ?? memoryDeciderStore();
  const decider = prior?.decider ?? new ScriptedDecider();
  if (prior === undefined) {
    await deciderStore.seed();
    await deciderStore.insertEntry({
      id: "entry-1",
      url: "https://decider.example.com/v1",
      model: "decider-model",
      keyEnv: "KEY",
      timeoutMs: 1000,
      enabled: true,
      position: 0,
    });
  }
  // Holds the next effort decision until released (see `holdEffort`).
  const holds: Promise<void>[] = [];
  // Holds the next session decision until released (see `holdSession`).
  const sessionHolds: { reached: () => void; released: Promise<void> }[] = [];
  const gated: DeciderPort = {
    async decideSession(r) {
      const hold = sessionHolds.shift();
      if (hold !== undefined) {
        hold.reached();
        await hold.released;
      }
      return decider.decideSession(r);
    },
    decideBuildMode: (r) => decider.decideBuildMode(r),
    scoreModel: (r) => decider.scoreModel(r),
    async decideEffort(r) {
      const hold = holds.shift();
      if (hold !== undefined) await hold;
      return decider.decideEffort(r);
    },
  };
  const deciders = createDeciderList({
    store: deciderStore,
    ports: () => gated,
    random: () => 0,
    clock,
    ids,
    bus,
    logger,
    tracer,
  });

  const inputsDeps = {
    db: store.db,
    repos: sqliteInputsRepositories,
    clock,
    ids,
    bus,
    logger,
    tracer,
  };
  const queue = createInputQueue(inputsDeps);
  const delivery = createInputDelivery({ ...inputsDeps, port });
  const tokens = prior?.tokens ?? createSessionTokens();
  const origin = createMcpOrigin();
  if (options.originSet !== false) origin.set(ORIGIN);

  const mcp = {
    plan: emptyPlan,
    reports: [] as { agentId: AgentId; report: RuntimeReport }[],
    plans: [] as unknown[],
    async reportRuntimeTools(agentId: AgentId, report: RuntimeReport) {
      mcp.reports.push({ agentId, report });
    },
    async planSession(request: unknown) {
      mcp.plans.push(request);
      return ok(mcp.plan);
    },
  };
  const skills = {
    prepared: undefined as Partial<PreparedSession> | undefined,
    requests: [] as unknown[],
    async prepareSession(req: { sessionId: string }) {
      skills.requests.push(req);
      return ok({ ...emptyPrepared(req.sessionId), ...skills.prepared });
    },
  };
  let settings = {
    mode: "standard" as ProjectMode,
    frontier: false,
    emptyTier: "up" as EmptyTier,
    ...options.settings,
  };
  const coreSkillRoles: SessionRole[] = [];
  let independence = options.reviewerIndependence ?? false;

  const progress = new FakeChangeProgress();

  const deps: SessionPoolDeps = {
    db: store.db,
    repo,
    port,
    sandbox,
    openWork: options.openWork ?? (async () => true),
    scratch,
    pools,
    deciders,
    projects: { settings: async () => settings },
    appSettings: {
      reviewerIndependence: async () =>
        typeof independence === "function" ? independence() : independence,
    },
    riskFiles: options.riskFiles ?? (async () => []),
    ...(options.sessionRules === undefined ? {} : { sessionRules: options.sessionRules }),
    progress,
    knownSecrets: options.knownSecrets ?? (() => []),
    paths: options.paths ?? { realpathOfDeepestExisting: async (path) => path },
    queue,
    delivery,
    mcp,
    skills,
    coreSkills: {
      pathFor: async (role) => {
        coreSkillRoles.push(role);
        return `/skills/core/${role}`;
      },
    },
    tokens,
    usage,
    origin,
    profiles: { forAgent: (a) => profileFor(a) },
    clock,
    ids,
    bus,
    logger,
    tracer,
    timers,
  };
  const pool = createSessionPool(deps);
  const shared: Shared = {
    store,
    clock,
    ids,
    bus,
    port,
    sandbox,
    scratch,
    repo,
    usage,
    poolsRepo,
    deciderStore,
    decider,
    tokens,
  };
  return {
    ...shared,
    shared,
    logger,
    tracer,
    timers,
    pools,
    deciders,
    progress,
    queue,
    delivery,
    origin,
    mcp,
    skills,
    coreSkillRoles,
    deps,
    pool,
    /** Holds the next effort decision; the returned function lets it go. */
    holdEffort(): () => void {
      let release: () => void = () => undefined;
      holds.push(new Promise<void>((resolve) => (release = resolve)));
      return () => release();
    },
    /** Holds the next session decision: `reached` resolves once it is asked, `release` answers it. */
    holdSession(): { readonly reached: Promise<void>; release(): void } {
      const reached = Promise.withResolvers<void>();
      const released = Promise.withResolvers<void>();
      sessionHolds.push({ reached: () => reached.resolve(), released: released.promise });
      return { reached: reached.promise, release: () => released.resolve() };
    },
    setSettings: (patch: Partial<typeof settings>): void => {
      settings = { ...settings, ...patch };
    },
    setTotalSessions: (totalSessions: number): void => {
      limits = { ...limits, totalSessions };
    },
    setReviewerIndependence: (v: boolean): void => {
      independence = v;
    },
    effortOf: (r: ModelRef): Promise<readonly Effort[]> => pools.offeredEfforts(r),
    dispose: () => (prior === undefined ? store.dispose() : Promise.resolve()),
  };
}

export type Bed = Awaited<ReturnType<typeof createBed>>;
