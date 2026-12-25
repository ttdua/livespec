import type {
  CreateSessionRequest,
  DeliverResult,
  Effort,
  InputDelivery,
  Logger,
  McpServerSpec,
  SessionId,
  SessionState,
  SessionUpdate,
} from "@livespec/contracts";
import type { TracePropagator } from "@livespec/telemetry";
import { accepts, type AgentProfile } from "../domain/profiles.ts";
import { errorName } from "../error-name.ts";
import { effortStep, modeStep, modelStep, type OptionStep } from "./config.ts";
import { answerPermission } from "./permissions.ts";
import {
  AcpRequestError,
  type AcpSessionProtocol,
  type AgentInfo,
  type AgentProcess,
  type ConfigOption,
  type PathResolver,
  type RequestMeta,
  type SessionModes,
} from "./protocol.ts";
import { SessionTurns } from "./turns.ts";
import { ToolCalls, UpdateHub } from "./updates.ts";

const CLOSE_TIMEOUT_MS = 1000;

/** Why setting up a session failed; mapped to the port's error codes by the adapter. */
export class SetupFailure extends Error {
  readonly code: "failed" | "unavailable";

  constructor(code: "failed" | "unavailable", message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "SetupFailure";
    this.code = code;
  }
}

export type RuntimeDeps = {
  readonly propagator: TracePropagator;
  readonly paths: PathResolver;
  readonly logger: Logger;
};

export type SessionPlan = {
  readonly profile: AgentProfile;
  readonly req: CreateSessionRequest;
  /** Reattach to this agent session id instead of creating one. */
  readonly resumeId: string | undefined;
};

function traceMeta(propagator: TracePropagator): RequestMeta {
  const meta: Record<string, string> = {};
  for (const [key, value] of Object.entries(propagator.inject())) {
    if (typeof value === "string") meta[key] = value;
  }
  return meta;
}

/** Resolves with `p`, or rejects once the process exits first. */
function beforeExit<T>(proc: AgentProcess, p: Promise<T>): Promise<T> {
  const exited = proc.exited.then((code): never => {
    throw new AcpRequestError(`agent exited with code ${String(code)}`, undefined);
  });
  return Promise.race([p, exited]);
}

/** Why `closing` did not succeed within `ms`, as log fields; `undefined` when it did. */
const closeFailure = (
  closing: Promise<void>,
  ms: number,
): Promise<{ error: string } | { code: "timeout" } | undefined> =>
  Promise.race([
    closing.then(
      () => undefined,
      (error: unknown) => ({ error: errorName(error) }),
    ),
    Bun.sleep(ms).then(() => ({ code: "timeout" as const })),
  ]);

/** One live agent session: its process, connection, turns and subscribers. */
export class LiveSession {
  readonly hub = new UpdateHub();
  readonly #proc: AgentProcess;
  readonly #acp: AcpSessionProtocol;
  readonly #deps: RuntimeDeps;
  readonly #toolCalls = new ToolCalls();
  #info: AgentInfo | undefined;
  #sessionId: SessionId | undefined;
  #agentSessionId = "";
  #options: readonly ConfigOption[] = [];
  #modes: SessionModes | undefined;
  #turns: SessionTurns | undefined;
  #replaying = false;
  #closed = false;

  constructor(proc: AgentProcess, acp: AcpSessionProtocol, deps: RuntimeDeps) {
    this.#proc = proc;
    this.#acp = acp;
    this.#deps = deps;
    void proc.exited.then((code) => this.#onExit(code));
  }

  get agentSessionId(): string {
    return this.#agentSessionId;
  }

  /** initialize, session/new (or resume/load), model and effort; throws `SetupFailure`. */
  async open(plan: SessionPlan): Promise<void> {
    this.#sessionId = plan.req.sessionId;
    try {
      const cwd = await this.#deps.paths.realpathOfDeepestExisting(plan.req.cwd);
      this.#listen(plan, cwd);
      const info = await beforeExit(this.#proc, this.#acp.initialize());
      this.#info = info;
      this.#checkName(plan.profile, info);
      await this.#attach(plan, info, cwd);
      await this.#applyMode(plan);
      await this.#select(plan.req);
      this.#turns = this.#newTurns(plan, info);
    } catch (error) {
      if (error instanceof SetupFailure) throw error;
      const reason = error instanceof Error ? error.message : String(error);
      throw new SetupFailure("failed", reason, { cause: error });
    }
  }

  state(): SessionState {
    if (this.#closed) return "closed";
    return this.#turns?.state() ?? "idle";
  }

  deliver(input: InputDelivery): Promise<DeliverResult> {
    return this.#turnsOf().deliver(input);
  }

  interrupt(): Promise<void> {
    return this.#turnsOf().interrupt();
  }

  async setEffort(effort: Effort): Promise<void> {
    await this.#apply(effortStep(this.#options, effort));
  }

  /** Ends the running turn as `interrupted`, closes the agent session and stops the process. */
  async close(): Promise<void> {
    if (this.#closed) return;
    this.#closed = true;
    this.#turns?.close();
    if (this.#info?.close === true && this.#agentSessionId !== "") {
      await this.#closeAgentSession();
    }
    await this.stop();
  }

  /** Asks the agent to close its session; a refusal or no answer in time is logged. */
  async #closeAgentSession(): Promise<void> {
    const failure = await closeFailure(this.#acp.close(this.#agentSessionId), CLOSE_TIMEOUT_MS);
    if (failure === undefined) return;
    this.#deps.logger.warn("agent session not closed", { sessionId: this.#sessionId, ...failure });
  }

  /** Stops the process without closing the agent session (failed setup). */
  async stop(): Promise<void> {
    this.#closed = true;
    this.#acp.dispose();
    await this.#proc.kill();
  }

  /** Stops the process for good: no update reaches subscribers from here on (daemon dispose). */
  async dispose(): Promise<void> {
    this.hub.mute();
    await this.stop();
  }

  #turnsOf(): SessionTurns {
    if (this.#turns === undefined) throw new Error("session is not open");
    return this.#turns;
  }

  #listen(plan: SessionPlan, cwd: string): void {
    this.#acp.onUpdate((sessionId, u) => {
      if (this.#replaying || sessionId !== this.#agentSessionId) return;
      const mapped = this.#toolCalls.map(u);
      if (mapped !== undefined) this.hub.emit(mapped);
    });
    this.#acp.onPermission(async (_, ask) => {
      const ctx = { role: plan.req.role, cwd, paths: this.#deps.paths };
      const { answer, update } = await answerPermission(ctx, ask);
      this.hub.emit(update);
      return answer;
    });
  }

  #checkName(profile: AgentProfile, info: AgentInfo): void {
    if (info.name === undefined) return;
    if (!accepts(profile, info.name)) {
      this.#warn(`agent profile ${profile.name} chosen, but the agent reports ${info.name}`);
    }
  }

  /** Stdio servers always; HTTP servers only when the agent advertises it. */
  #servers(info: AgentInfo, specs: readonly McpServerSpec[]): McpServerSpec[] {
    return specs.filter((s) => {
      if (s.transport === "stdio" || info.mcpHttp) return true;
      this.#warn(`MCP server ${s.name} left out: the agent does not support HTTP servers`);
      return false;
    });
  }

  async #attach(plan: SessionPlan, info: AgentInfo, cwd: string): Promise<void> {
    const params = {
      cwd,
      mcpServers: this.#servers(info, plan.req.mcpServers),
      meta: plan.profile.sessionMeta(plan.req),
    };
    if (plan.resumeId === undefined) {
      const opened = await beforeExit(this.#proc, this.#acp.newSession(params));
      this.#agentSessionId = opened.sessionId;
      this.#options = opened.configOptions;
      this.#modes = opened.mode;
      return;
    }
    const via = info.resume ? "resume" : info.loadSession ? "load" : undefined;
    if (via === undefined) {
      throw new SetupFailure("unavailable", "agent supports neither session/resume nor load");
    }
    this.#agentSessionId = plan.resumeId;
    // Updates `session/load` replays are history, not news.
    this.#replaying = via === "load";
    try {
      const opened = await beforeExit(
        this.#proc,
        this.#acp.resumeSession({ ...params, sessionId: plan.resumeId, via }),
      );
      this.#options = opened.configOptions;
      this.#modes = opened.mode;
    } finally {
      this.#replaying = false;
    }
  }

  /** Sets the profile's session mode for the role; the session opens without it with a warning. */
  async #applyMode(plan: SessionPlan): Promise<void> {
    const wanted = plan.profile.mode(plan.req.role);
    const step = modeStep(this.#modes, wanted);
    if (step.kind === "keep") return;
    if (step.kind === "warn") return this.#warn(step.message);
    try {
      await beforeExit(this.#proc, this.#acp.setMode(this.#agentSessionId, step.modeId));
    } catch (error) {
      // A refusal leaves the session usable; only an exit fails setup.
      if (!(error instanceof AcpRequestError) || error.code === undefined) throw error;
      this.#warn(
        `agent refused mode ${step.modeId}; keeping ${this.#modes?.current ?? "its mode"}`,
      );
    }
  }

  async #select(req: CreateSessionRequest): Promise<void> {
    await this.#apply(modelStep(this.#options, req.model.modelId));
    await this.#apply(effortStep(this.#options, req.effort));
  }

  async #apply(step: OptionStep): Promise<void> {
    if (step.kind === "keep") return;
    if (step.kind === "warn") return this.#warn(step.message);
    if (step.kind === "fail") throw new SetupFailure("failed", step.message);
    const set = this.#acp.setOption(this.#agentSessionId, step.configId, step.value);
    this.#options = await beforeExit(this.#proc, set);
  }

  #newTurns(plan: SessionPlan, info: AgentInfo): SessionTurns {
    const sid = this.#agentSessionId;
    const meta = () => traceMeta(this.#deps.propagator);
    return new SessionTurns({
      io: {
        prompt: (blocks) => this.#acp.prompt(sid, blocks, meta()),
        steer: (blocks) => this.#acp.steer(sid, blocks, meta()),
        cancel: () => this.#acp.cancel(sid),
      },
      onPromptFailed: (code) =>
        this.#warn(code === undefined ? "prompt failed" : `prompt failed with error ${code}`),
      steering: plan.profile.steering === "ext" && info.steering,
      usageSource: plan.profile.usageSource,
      // A reattached session already had its preamble.
      preamble: plan.resumeId === undefined ? plan.req.preamble : undefined,
      emit: (u: SessionUpdate) => this.hub.emit(u),
      onSteeringLost: (error) =>
        this.#deps.logger.warn("steering unavailable, holding Inputs for the turn boundary", {
          sessionId: plan.req.sessionId,
          code: error instanceof AcpRequestError ? error.code : undefined,
        }),
    });
  }

  #warn(message: string): void {
    this.hub.emit({ kind: "warning", message });
  }

  #onExit(code: number | null): void {
    this.#turns?.exit();
    this.#closed = true;
    this.#acp.dispose();
    this.hub.emit({ kind: "exited", code });
  }
}
