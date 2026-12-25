import { errorCode, errorName } from "../error-name.ts";
import {
  domainError,
  err,
  ok,
  type AgentId,
  type AgentSessionErrorCode,
  type AgentSessionPort,
  type Async,
  type CreateSessionRequest,
  type Logger,
  type SessionHandle,
  type SessionId,
} from "@livespec/contracts";
import type { WorkerAgent } from "@livespec/model-pools";
import type { TracePropagator } from "@livespec/telemetry";
import type { AgentProfile } from "../domain/profiles.ts";
import { READ_ONLY_ROLES } from "../domain/roles.ts";
import { isLockingConfinement } from "../sandbox/confinement.ts";
import { REFUSAL_DETAILS, SandboxRefusal } from "../sandbox/refusal.ts";
import type { AgentSandbox } from "../sandbox/sandbox.ts";
import { spawnConfined } from "./confined-spawn.ts";
import { agentEnv } from "./env.ts";
import type { AgentProcess, AgentSpawner, PathResolver } from "./protocol.ts";
import { LiveSession, SetupFailure } from "./session-runtime.ts";
import { SessionStarts, type SessionStart } from "./session-starts.ts";
import { connectV1 } from "./v1/connection.ts";

type C = AgentSessionErrorCode;

export type AcpAgentSessionsDeps = {
  agents(id: AgentId): Promise<WorkerAgent | undefined>;
  spawner: AgentSpawner;
  env: Readonly<Record<string, string | undefined>>;
  telemetryEnv: Record<string, string>;
  propagator: TracePropagator;
  paths: PathResolver;
  logger: Logger;
  /** The same selection the pool uses, so both agree on the agent's profile. */
  readonly profiles: { forAgent(a: WorkerAgent): AgentProfile };
  /** Confines the agent processes of read-only roles. */
  readonly sandbox: Pick<AgentSandbox, "wrap">;
};

export type AcpAgentSessions = AgentSessionPort & {
  /**
   * Stops every agent process without closing its agent session, also one that is still starting:
   * its pending `create` or `resume` then fails with `closed`.
   */
  disposeAll(): Promise<void>;
};

const fail = (code: C, message: string) => err(domainError<C>(code, message));
const notFound = (id: SessionId) => fail("not-found", `Unknown session ${id}`);
const refused = (error: SandboxRefusal) =>
  err(domainError<C>("unavailable", error.message, REFUSAL_DETAILS));
const closedError = (id: SessionId) => fail("closed", `Session ${id} is closed`);

/** `AgentSessionPort` over ACP v1: one agent process per session. */
export function createAcpAgentSessions(deps: AcpAgentSessionsDeps): AcpAgentSessions {
  const sessions = new Map<SessionId, LiveSession>();
  const starts = new SessionStarts();
  const logger = deps.logger.child({ module: "acp-agent-sessions" });

  async function start(
    req: CreateSessionRequest,
    resumeId: string | undefined,
  ): Async<SessionHandle, C> {
    const live = sessions.get(req.sessionId);
    if (starts.has(req.sessionId) || (live !== undefined && live.state() !== "closed")) {
      return fail("failed", `Session ${req.sessionId} is already open`);
    }
    // Claimed before the first await, so a concurrent create of the same id is refused.
    const starting = starts.claim(req.sessionId);
    try {
      const agent = await deps.agents(req.agentId);
      if (starting.ended) return closedError(req.sessionId);
      if (agent === undefined) return fail("unavailable", `Unknown agent ${req.agentId}`);
      return await launch(agent, req, resumeId, starting);
    } catch (error) {
      if (starting.ended) return closedError(req.sessionId);
      // Class name only: an unexpected error's message may carry request values.
      logger.error("session start failed unexpectedly", {
        error: errorName(error),
      });
      return fail("failed", error instanceof Error ? error.message : String(error));
    } finally {
      starts.release(req.sessionId, starting);
    }
  }

  async function launch(
    agent: WorkerAgent,
    req: CreateSessionRequest,
    resumeId: string | undefined,
    starting: SessionStart,
  ): Async<SessionHandle, C> {
    const log = logger.child({ sessionId: req.sessionId, agentId: agent.id });
    const profile = deps.profiles.forAgent(agent);
    const readOnly = READ_ONLY_ROLES.includes(req.role);
    const confinement = readOnly ? req.confinement : undefined;
    if (readOnly && (confinement === undefined || !isLockingConfinement(confinement))) {
      log.warn("read-only session refused without a locking confinement");
      return fail("unavailable", `Session ${req.sessionId} has no locking sandbox confinement`);
    }
    /** Whether the start has been given up by now. */
    const givenUp = () => starting.ended;
    let proc: AgentProcess | undefined;
    try {
      const own = { command: agent.command, args: agent.args };
      const env = spawnEnv(profile, req, log);
      proc =
        confinement === undefined
          ? deps.spawner.spawn({ ...own, cwd: req.cwd, env })
          : await spawnConfined(
              { sandbox: deps.sandbox, spawner: deps.spawner, logger: log },
              {
                own,
                cwd: req.cwd,
                env,
                confinement,
                access: profile.sandboxAccess(req.model.modelId),
                ended: givenUp,
                spawned: (p) => starting.stopWith(() => discard(undefined, p, log)),
              },
            );
    } catch (error) {
      if (starting.ended) return closedError(req.sessionId);
      log.warn("agent process did not start", {
        error: errorName(error),
        code: errorCode(error),
      });
      if (error instanceof SandboxRefusal) return refused(error);
      return fail("unavailable", `cannot start agent ${agent.id}`);
    }
    if (proc === undefined) return closedError(req.sessionId);
    if (givenUp()) {
      await discard(undefined, proc, log);
      return closedError(req.sessionId);
    }
    let session: LiveSession | undefined;
    try {
      const opened = new LiveSession(proc, connectV1(proc.stdin, proc.stdout), deps);
      session = opened;
      starting.stopWith(() => discard(opened, proc, log));
      await opened.open({ profile, req, resumeId });
    } catch (error) {
      await discard(session, proc, log);
      if (starting.ended) return closedError(req.sessionId);
      const code = error instanceof SetupFailure ? error.code : "failed";
      const message = error instanceof Error ? error.message : String(error);
      // Code and server names only: setup messages can echo request values (models, env).
      const servers = req.mcpServers.map((s) => s.name);
      log.warn("agent session setup failed", { code, servers });
      return fail(code, message);
    }
    if (starting.ended) {
      await discard(session, proc, log);
      return closedError(req.sessionId);
    }
    starts.release(req.sessionId, starting);
    sessions.set(req.sessionId, session);
    return ok({ sessionId: req.sessionId, agentSessionId: session.agentSessionId });
  }

  /** The daemon's agent environment with the profile's variables on top; names only are logged. */
  function spawnEnv(profile: AgentProfile, req: CreateSessionRequest, log: Logger) {
    const base = agentEnv(deps.env, deps.telemetryEnv);
    const own = profile.env(req.role);
    for (const variable of Object.keys(own)) {
      if (variable in base) log.debug("profile overrides agent variable", { variable });
    }
    return { ...base, ...own };
  }

  /** Kills a process whose session never opened; a failing kill is logged, not thrown. */
  async function discard(
    session: LiveSession | undefined,
    proc: AgentProcess,
    log: Logger,
  ): Promise<void> {
    try {
      await (session === undefined ? proc.kill() : session.stop());
    } catch (error) {
      log.warn("killing the failed agent process failed", { error: errorName(error) });
    }
  }

  /** The open session, or the port error for an unknown or closed one. */
  function openSession(id: SessionId) {
    const s = sessions.get(id);
    if (s === undefined) return notFound(id);
    if (s.state() === "closed") return closedError(id);
    return ok(s);
  }

  async function guarded<T>(id: SessionId, f: (s: LiveSession) => Promise<T>): Async<T, C> {
    const found = openSession(id);
    if (!found.ok) return found;
    try {
      return ok(await f(found.value));
    } catch (error) {
      if (found.value.state() === "closed") return closedError(id);
      return fail("failed", error instanceof Error ? error.message : String(error));
    }
  }

  return {
    create: (req) => start(req, undefined),
    resume: (req) => start(req, req.agentSessionId),
    deliver: (id, input) => guarded(id, (s) => s.deliver(input)),
    setEffort: (id, effort) => guarded(id, (s) => s.setEffort(effort)),
    interrupt: (id) => guarded(id, (s) => s.interrupt()),
    async close(id) {
      if (await starts.end(id)) return ok(undefined);
      const s = sessions.get(id);
      if (s === undefined) return notFound(id);
      await s.close();
      return ok(undefined);
    },
    async state(id) {
      const s = sessions.get(id);
      return s === undefined ? notFound(id) : ok(s.state());
    },
    subscribe(id, listener) {
      return sessions.get(id)?.hub.subscribe(listener) ?? (() => {});
    },
    async disposeAll() {
      const all = [...sessions.values()];
      sessions.clear();
      await Promise.all([starts.endAll(), ...all.map((s) => s.dispose())]);
    },
  };
}
