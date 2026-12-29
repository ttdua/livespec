import { isAbsolute, resolve } from "node:path";
import { sqliteChangeRepositories, type MainSessions } from "@livespec/changes";
import type { Logger, SessionRole } from "@livespec/contracts";
import { singleton, type Registry, type Resolver } from "@livespec/di";
import type { AppSettingsService, ProjectService } from "@livespec/projects";
import { createInputDelivery, type InputsDeps } from "@livespec/inputs";
import { CORE_SKILLS, coreSkillName } from "@livespec/prompts";
import { errorName, profileFor } from "@livespec/session-pool";
import {
  bunSpawner,
  createAcpAgentSessions,
  createAgentSandbox,
  noAgentSandbox,
  nodePathResolver,
  type AcpAgentSessions,
  type AgentSandbox,
} from "@livespec/session-pool/acp";
import {
  createMcpOrigin,
  createSessionPool,
  poolMainSessions,
  sqliteSessionRepository,
  systemTimers,
  type CoreSkillPaths,
  type SessionPoolDeps,
  type SessionPool,
} from "@livespec/session-pool/server";
import { sqliteUnitRepositories, type UnitRepository } from "@livespec/units";
import { contentHash, type Materialiser } from "@livespec/skills";
import { bunSkillCodec, createMaterialiser } from "@livespec/skills/server";
import { createFactRepository } from "@livespec/usage";
import { changeProgressOf } from "./change-progress.ts";
import { mainSessionRequest } from "./main-session-request.ts";
import { openWorkOf } from "./open-work.ts";
import { sessionScratchOf } from "./session-scratch-adapters.ts";
import {
  AgentSessionsToken,
  AppSettingsToken,
  ClockToken,
  DeciderListToken,
  EventBusToken,
  IdGeneratorToken,
  InputDeliveryToken,
  InputQueueToken,
  LoggerToken,
  McpLibraryToken,
  McpOriginToken,
  ModelPoolsToken,
  ProjectsToken,
  RepoWorkspaceToken,
  SessionPoolToken,
  SessionTokensToken,
  SkillLibraryToken,
  StoreToken,
  TracePropagatorToken,
  TracerToken,
  UsageToken,
} from "./tokens.ts";
import type { AppAdapters } from "./wire.ts";

/** Materialises each role's core skill under the skill library root, once per content. */
export function coreSkillPaths(materialiser: Materialiser): CoreSkillPaths {
  return {
    async pathFor(role: SessionRole) {
      const name = coreSkillName(role);
      const skill = CORE_SKILLS.find((s) => s.name === name);
      if (skill === undefined) throw new Error(`no core skill for role ${role}`);
      return materialiser.ensure({
        name: skill.name,
        contentHash: contentHash(skill.files, bunSkillCodec),
        files: skill.files,
      });
    },
  };
}

/** The launch's view of a project's settings; a failed lookup yields the defaults. */
export function projectSettingsOf(
  projects: Pick<ProjectService, "get">,
  logger: Logger,
): SessionPoolDeps["projects"]["settings"] {
  return async (id) => {
    const found = await projects.get(id);
    if (!found.ok) {
      logger.warn("project settings unavailable, using defaults", { code: found.error.code });
      return { mode: "standard", frontier: false, emptyTier: "up" };
    }
    const { mode, frontier, emptyTier } = found.value.settings.value;
    return { mode, frontier, emptyTier };
  };
}

/** The pool's view of the app setting: the stored value at each read. */
export function appIndependenceOf(
  settings: Pick<AppSettingsService, "get">,
): SessionPoolDeps["appSettings"] {
  return { reviewerIndependence: async () => (await settings.get()).value.reviewerIndependence };
}

/** The files of a change's live inline units; subagent and dropped units are not the main session's work. A shaping has no units. */
export function riskFilesOf(units: Pick<UnitRepository, "units">): SessionPoolDeps["riskFiles"] {
  return async (subject) => {
    if (subject.kind !== "change") return [];
    return (await units.units(subject.id))
      .filter((u) => !u.dropped && u.classification.buildMode === "inline")
      .flatMap((u) => u.contract.files);
  };
}

function poolOf(
  r: Resolver,
  a: Pick<AppAdapters, "skills" | "knownSecrets" | "dataDir" | "sessionScratch">,
  sandbox: AgentSandbox,
): SessionPool {
  const settings = r.resolve(AppSettingsToken);
  const projects = r.resolve(ProjectsToken);
  const logger = r.resolve(LoggerToken);
  return createSessionPool({
    db: r.resolve(StoreToken),
    repo: sqliteSessionRepository(r.resolve(StoreToken)),
    port: r.resolve(AgentSessionsToken),
    sandbox,
    openWork: openWorkOf(r.resolve(StoreToken)),
    scratch:
      a.sessionScratch ??
      sessionScratchOf(a.dataDir, { settings, projects, home: a.skills.home, logger }),
    pools: r.resolve(ModelPoolsToken),
    deciders: r.resolve(DeciderListToken),
    projects: { settings: projectSettingsOf(projects, logger) },
    appSettings: appIndependenceOf(settings),
    riskFiles: riskFilesOf(sqliteUnitRepositories(r.resolve(StoreToken))),
    progress: changeProgressOf({
      changes: sqliteChangeRepositories(r.resolve(StoreToken)),
      facts: createFactRepository(r.resolve(StoreToken)),
    }),
    knownSecrets: a.knownSecrets,
    paths: nodePathResolver,
    queue: r.resolve(InputQueueToken),
    delivery: r.resolve(InputDeliveryToken),
    mcp: r.resolve(McpLibraryToken),
    skills: r.resolve(SkillLibraryToken),
    coreSkills: coreSkillPaths(createMaterialiser(a.skills.root)),
    tokens: r.resolve(SessionTokensToken),
    usage: r.resolve(UsageToken),
    origin: r.resolve(McpOriginToken),
    profiles: { forAgent: (agent) => profileFor(agent) },
    clock: r.resolve(ClockToken),
    ids: r.resolve(IdGeneratorToken),
    bus: r.resolve(EventBusToken),
    logger,
    tracer: r.resolve(TracerToken),
    timers: systemTimers,
  });
}

/** Runs the pool's recovery once the origin is set; not awaited, failures are logged. */
function recoverOnOrigin(pool: SessionPool, r: Resolver): void {
  const logger = r.resolve(LoggerToken);
  r.resolve(McpOriginToken).onSet((origin) => {
    pool.recover(origin).catch((error: unknown) => {
      logger.error("session recovery failed", {
        error: errorName(error),
      });
    });
  });
}

/**
 * The host's sandbox, which keeps its files in the data directory. It refuses every read-only
 * session without a data directory, or when `HOME` of `env` does not name `home`.
 */
export function sandboxOf(
  dataDir: string | undefined,
  env: Readonly<Record<string, string | undefined>>,
  home: string,
  logger: Logger,
): AgentSandbox {
  if (dataDir === undefined) return noAgentSandbox("no data directory");
  if (env.HOME === undefined || !isAbsolute(env.HOME) || resolve(env.HOME) !== resolve(home)) {
    return noAgentSandbox("HOME does not name the user's home folder");
  }
  return createAgentSandbox({ dataDir, env, home, logger });
}

/**
 * Binds the agent sessions adapter, the Input delivery over it, the MCP origin holder and the
 * session pool, which recovers the stored sessions once the origin is set. Instances are disposed
 * in reverse creation order: the pool (created after the adapter it resolves) stops first, then
 * the adapter closes the agent processes without ending their sessions; the store goes last.
 */
export function bindSessions(
  registry: Registry,
  a: Pick<
    AppAdapters,
    | "agentSessions"
    | "agentTelemetryEnv"
    | "env"
    | "knownSecrets"
    | "skills"
    | "dataDir"
    | "agentSandbox"
    | "sessionScratch"
    | "logger"
  >,
  inputsDepsOf: (r: Resolver) => InputsDeps,
): Registry {
  const sandbox = a.agentSandbox ?? sandboxOf(a.dataDir, a.env ?? {}, a.skills.home, a.logger);
  return registry
    .bind(
      AgentSessionsToken,
      singleton<AcpAgentSessions>(
        (r) =>
          a.agentSessions ??
          createAcpAgentSessions({
            agents: async (id) =>
              (await r.resolve(ModelPoolsToken).listAgents()).find((agent) => agent.id === id),
            spawner: bunSpawner,
            env: a.env ?? {},
            telemetryEnv: a.agentTelemetryEnv ?? {},
            propagator: r.resolve(TracePropagatorToken),
            paths: nodePathResolver,
            logger: r.resolve(LoggerToken),
            profiles: { forAgent: (agent) => profileFor(agent) },
            sandbox,
          }),
        { dispose: (sessions) => sessions.disposeAll() },
      ),
    )
    .bind(
      InputDeliveryToken,
      singleton((r) =>
        createInputDelivery({ ...inputsDepsOf(r), port: r.resolve(AgentSessionsToken) }),
      ),
    )
    .bind(
      McpOriginToken,
      singleton(() => createMcpOrigin()),
    )
    .bind(
      SessionPoolToken,
      singleton(
        (r) => {
          const pool = poolOf(r, a, sandbox);
          recoverOnOrigin(pool, r);
          return pool;
        },
        { dispose: (pool) => pool.dispose() },
      ),
    );
}

/**
 * Builds the session pool, so it follows change events and recovers the stored sessions as soon
 * as the origin is set; an app-start step.
 */
export function startSessions(r: Resolver): void {
  r.resolve(SessionPoolToken);
}

/** The changes service's main sessions over the pool. */
export function poolMainSessionsOf(r: Resolver): MainSessions {
  return poolMainSessions(
    r.resolve(SessionPoolToken),
    mainSessionRequest({
      changes: sqliteChangeRepositories(r.resolve(StoreToken)),
      projects: r.resolve(ProjectsToken),
      workspace: r.resolve(RepoWorkspaceToken),
      logger: r.resolve(LoggerToken),
    }),
  );
}
