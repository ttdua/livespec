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
import { profileFor } from "../domain/profiles.ts";
import { agentEnv } from "./env.ts";
import type { AgentSpawner, PathResolver } from "./protocol.ts";
import { LiveSession, SetupFailure } from "./session-runtime.ts";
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
};

export type AcpAgentSessions = AgentSessionPort & { disposeAll(): Promise<void> };

const fail = (code: C, message: string) => err(domainError<C>(code, message));
const notFound = (id: SessionId) => fail("not-found", `Unknown session ${id}`);
const closedError = (id: SessionId) => fail("closed", `Session ${id} is closed`);

/** `AgentSessionPort` over ACP v1: one agent process per session. */
export function createAcpAgentSessions(deps: AcpAgentSessionsDeps): AcpAgentSessions {
  const sessions = new Map<SessionId, LiveSession>();
  const opening = new Set<SessionId>();
  const logger = deps.logger.child({ module: "acp-agent-sessions" });

  async function start(
    req: CreateSessionRequest,
    resumeId: string | undefined,
  ): Async<SessionHandle, C> {
    const live = sessions.get(req.sessionId);
    if (opening.has(req.sessionId) || (live !== undefined && live.state() !== "closed")) {
      return fail("failed", `Session ${req.sessionId} is already open`);
    }
    const agent = await deps.agents(req.agentId);
    if (agent === undefined) return fail("unavailable", `Unknown agent ${req.agentId}`);
    opening.add(req.sessionId);
    try {
      return await launch(agent, req, resumeId);
    } finally {
      opening.delete(req.sessionId);
    }
  }

  async function launch(
    agent: WorkerAgent,
    req: CreateSessionRequest,
    resumeId: string | undefined,
  ): Async<SessionHandle, C> {
    const log = logger.child({ sessionId: req.sessionId, agentId: agent.id });
    let session: LiveSession;
    try {
      const proc = deps.spawner.spawn({
        command: agent.command,
        args: agent.args,
        cwd: req.cwd,
        env: agentEnv(deps.env, deps.telemetryEnv),
      });
      session = new LiveSession(proc, connectV1(proc.stdin, proc.stdout), deps);
    } catch (error) {
      log.warn("agent process did not start", { error });
      return fail("unavailable", `cannot start agent ${agent.id}`);
    }
    try {
      await session.open({ profile: profileFor(agent.command), req, resumeId });
    } catch (error) {
      await session.stop();
      const code = error instanceof SetupFailure ? error.code : "failed";
      const message = error instanceof Error ? error.message : String(error);
      // Server names only: the request's env and header values never reach a log.
      const servers = req.mcpServers.map((s) => s.name);
      log.warn("agent session setup failed", { code, message, servers });
      return fail(code, message);
    }
    sessions.set(req.sessionId, session);
    return ok({ sessionId: req.sessionId, agentSessionId: session.agentSessionId });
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
      await Promise.all(all.map((s) => s.stop()));
    },
  };
}
