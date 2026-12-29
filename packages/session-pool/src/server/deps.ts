import type {
  AgentSessionPort,
  Async,
  ChangeId,
  Clock,
  DomainError,
  Effort,
  EmptyTier,
  EventBus,
  IdGenerator,
  Logger,
  ModelRef,
  PhaseKind,
  Priority,
  ProjectId,
  ProjectMode,
  Result,
  SessionId,
  SessionRole,
  ShapingId,
  UnitId,
  Tracer,
  TimelineEvents,
  UsagePort,
  WorkBrief,
} from "@livespec/contracts";
import type { DeciderList } from "@livespec/decider-system-one/server";
import type { RulesSessionDecision, SessionRulesInput, Work } from "@livespec/decider";
import type {
  Input,
  InputDelivery as InputDeliveryService,
  InputQueue,
  NewInput,
} from "@livespec/inputs";
import type { SessionTokens } from "@livespec/mcp";
import type { McpLibrary } from "@livespec/mcp-library";
import type { ModelPools } from "@livespec/model-pools/server";
import type { WorkerAgent } from "@livespec/model-pools";
import type { SkillLibrary } from "@livespec/skills/server";
import type { OutboxTables } from "@livespec/store";
import type { Kysely } from "kysely";
import type { AgentProfile } from "../domain/profiles.ts";
import type { ActivityRow, PoolSessionState, SessionSubject } from "../domain/values.ts";
import type { TriggerRef } from "../domain/trigger-ref.ts";
import type { AgentSandbox } from "../sandbox/sandbox.ts";
import type { SessionScratch } from "../scratch/session-scratch.ts";
import type { ToolDetail } from "../domain/tool-detail.ts";
import type { SessionRecord, SessionRepository, SessionsTables } from "../store/index.ts";
import type { SessionPin } from "../store/records.ts";

export type SessionPoolErrorCode =
  "invalid-role" | "session-not-found" | "unavailable" | "store-failed" | "work-closed";

/** Holder of the daemon's MCP origin; `set` takes effect once, later calls are ignored. */
export type McpOrigin = {
  get(): string | undefined;
  set(origin: string): void;
  /** Runs `f` when the origin is set, or at once when it already is. `f` must not throw. */
  onSet(f: (origin: string) => void): void;
};

/** Materialises the core skill of a role and returns its directory. */
export type CoreSkillPaths = { pathFor(role: SessionRole): Promise<string> };

export type PoolTimers = { after(ms: number, f: () => void): { cancel(): void } };

export type OpenSessionRequest = {
  readonly projectId: ProjectId;
  readonly subject: SessionSubject;
  readonly role: Exclude<SessionRole, "orchestrator">;
  readonly cwd: string;
  readonly work: Work;
  readonly phaseKind?: PhaseKind;
  readonly taskId: string;
  /** The change's priority, for a change subject; defaults to `normal`. */
  readonly priority?: Priority;
  /** The work brief for the launch decision; bounded when stored. */
  readonly brief?: WorkBrief;
  readonly pack?: { readonly versionId: string; readonly phaseId: string };
  /** Caller-chosen id: opening again with a stored id returns that session. */
  readonly id?: SessionId;
  /**
   * A subagent only: the session whose role, notes and answers the new one takes over, also for
   * another task. An unknown id is ignored.
   */
  readonly follows?: SessionId;
  /** The unit the session works on; named on its usage records. */
  readonly unitId?: UnitId;
  /** 1 (the default) for the first attempt. */
  readonly attempt?: number;
  /** Models earlier attempts ran on. */
  readonly triedModels?: readonly ModelRef[];
  /**
   * Launches on the pinned model when eligible, waiting while it is busy; the pinned effort applies
   * either way.
   */
  readonly pin?: SessionPin;
};

export type SessionView = {
  readonly id: SessionId;
  readonly projectId: ProjectId;
  readonly subject: SessionSubject;
  readonly role: SessionRole;
  /** Set for main and Shaping sessions only. */
  readonly generation: number | null;
  readonly taskId: string;
  readonly phaseKind: PhaseKind | null;
  readonly state: PoolSessionState;
  readonly model: ModelRef | null;
  readonly effort: Effort | null;
  readonly createdAt: Date;
  readonly endedAt: Date | null;
  readonly endReason: string | null;
  readonly activityVersion: number;
  /** Whether the session waits after an interrupt; `false` unless it is starting, idle or running. */
  readonly held: boolean;
  /** Whether the session holds its role now. */
  readonly current: boolean;
};

export type { ActivityRow, TriggerRef };

/**
 * How `enqueue` hands the stored Input to the agent: `awaited` returns after the delivery step,
 * `background` returns once the Input and its trigger are stored and only logs a failed delivery.
 */
export type EnqueueOptions = { readonly delivery?: "awaited" | "background" };

/** The session that holds the role after a `replace`. */
export type Replaced = {
  readonly session: SessionId;
  /** Whether this call opened `session` in place of another one. */
  readonly replaced: boolean;
};

/** Why a launch cannot proceed until the models or the host change. */
export type LaunchBlockReason = "no-model" | "no-sandbox";

export type SessionPool = {
  /**
   * Stores a `pending` session and answers its id without waiting for its launch. A subject that has
   * a main or Shaping session, ended or not, answers the one that holds that role. Earlier sessions
   * of the role are stopped first, which an agent that hangs can delay by 10 seconds. `work-closed`
   * when a new session would work on something that is not open; nothing is stored then.
   */
  open(r: OpenSessionRequest): Async<SessionId, "invalid-role" | "store-failed" | "work-closed">;
  enqueue(
    s: SessionId,
    input: Omit<NewInput, "sessionId">,
    trigger?: TriggerRef,
    options?: EnqueueOptions,
  ): Async<Input, "invalid-input" | "session-not-found">;
  interrupt(s: SessionId): Async<void, "session-not-found" | "unavailable">;
  close(s: SessionId): Async<void, "session-not-found">;
  /**
   * Opens a successor of `s`, stops the other sessions of its role, moves their unread Inputs and
   * queues a handoff. When `s` no longer holds its role it opens nothing and answers the holder,
   * which it launches when still `pending` and gives the handoff it lacks. With `inheritWait` the
   * successor keeps the wait after an interrupt. `unavailable` can leave a stored successor, whose
   * handoff could not be queued; calling again completes it. `work-closed` when the work of `s` is
   * not open.
   */
  replace(
    s: SessionId,
    o?: { readonly inheritWait?: boolean },
  ): Async<Replaced, "session-not-found" | "unavailable" | "work-closed">;
  listSessions(
    q: { changeId: ChangeId } | { shapingId: ShapingId },
  ): Promise<readonly SessionView[]>;
  /** One pool session, read from the store only; `undefined` for an unknown id. */
  session(s: SessionId): Promise<SessionView | undefined>;
  activity(s: SessionId, q: { after: number; limit: number }): Promise<readonly ActivityRow[]>;
  /** The newest rows, those before `before` when given, ascending. */
  latestActivity(
    s: SessionId,
    q: { before?: number; limit: number },
  ): Promise<readonly ActivityRow[]>;
  /** The diffs and output of one tool call row; `undefined` when it has none. */
  activityDetail(s: SessionId, seq: number): Promise<ToolDetail | undefined>;
  /**
   * Ends the agent process of an idle session, revokes its token and makes it `resting`; no
   * `session.ended` is published. A resting or ended session is left as it is. A pending, starting
   * or running one answers `session-busy`.
   */
  rest(s: SessionId): Async<void, "session-not-found" | "session-busy">;
  /**
   * Resumes the agent session of a resting session with a new token, makes it `idle` and delivers
   * its queued Inputs; a pending or live one is left as it is. A failed resume makes it `failed`.
   * Answers `unavailable` then, for an ended session, and while the origin is not set, in which
   * case the session stays `resting`.
   */
  reattach(s: SessionId): Async<void, "session-not-found" | "unavailable">;
  /**
   * Sets the effort the decider policy fixes for `fixRound` on an idle session, whatever its role
   * and model; the highest offered level when the decision cannot be recorded. The policy fixes a
   * level for round 5 only, so pass 5 for later rounds. A pending, starting
   * or running session answers `session-busy`; a resting or ended one, or a refusing agent,
   * `unavailable`, keeping the effort.
   */
  setFixRoundEffort(
    s: SessionId,
    fixRound: number,
  ): Async<void, "session-not-found" | "session-busy" | "unavailable">;
  /**
   * Calls `f` once for each ended turn, after the session is stored `idle`, outside the session's
   * serial chain. What `f` throws is logged. Returns the unsubscribe function.
   */
  onTurnEnded(f: (s: SessionId) => void): () => void;
  /**
   * Calls `f` once per session when a launch attempt finds no working sandbox, no eligible model,
   * or no eligible model busy and none that can be chosen, outside the session's serial chain.
   * What `f` throws is logged. Returns the unsubscribe function.
   */
  onLaunchBlocked(f: (s: SessionId, reason: LaunchBlockReason) => void): () => void;
  /**
   * Whether the session is neither pending, starting nor running and has no queued Input that
   * wakes it; decided on the session's serial chain.
   */
  isQuiet(s: SessionId): Promise<boolean>;
  /** Resolves once the first `recover` has ended, also when parts of it failed. */
  recovered(): Promise<void>;
  /** Resumes the stored sessions after a restart; `origin` is the daemon's MCP origin. */
  recover(origin: string): Promise<void>;
  /**
   * Stops agent processes and timers and waits for scratch folders being removed; stored sessions
   * keep their state for the next start.
   */
  dispose(): Promise<void>;
};

/** What the pool reads of a change at effort-request time; either read may reject or hang. */
export type ChangeProgress = {
  /** The change's current phase kind; `undefined` when it has none. */
  phase(changeId: ChangeId): Promise<PhaseKind | undefined>;
  /** Attempt and review events at or after `since`, the latest `limit`, marked when cut. */
  outcomes(changeId: ChangeId, since: Date, limit: number): Promise<TimelineEvents>;
};

/** The service fields are narrowed to the methods the pool uses. */
export type SessionPoolDeps = {
  readonly db: Kysely<OutboxTables & SessionsTables>;
  readonly repo: SessionRepository;
  readonly port: AgentSessionPort;
  /** Tells whether read-only sessions can be locked in on this host. */
  readonly sandbox: Pick<AgentSandbox, "check" | "objection">;
  /**
   * Whether the work of a session is open: its subject is, and its task has not ended; an unknown
   * task counts as open. Read at each open, replacement, launch and recovery; a rejection counts as
   * open. It may be called on the session's serial chain, so it must not wait for the pool.
   */
  readonly openWork: (work: Pick<SessionRecord, "subject" | "taskId">) => Promise<boolean>;
  /** The writable folders of read-only sessions. */
  readonly scratch: SessionScratch;
  readonly pools: Pick<
    ModelPools,
    | "candidates"
    | "eligibleModels"
    | "offeredEfforts"
    | "listModels"
    | "listAgents"
    | "reportCacheLoss"
    | "slots"
  >;
  readonly deciders: Pick<DeciderList, "decideSession" | "decideEffort">;
  readonly projects: {
    settings(p: ProjectId): Promise<{ mode: ProjectMode; frontier: boolean; emptyTier: EmptyTier }>;
  };
  /** App-wide reviewer independence, read at each launch decision. */
  readonly appSettings: { reviewerIndependence(): Promise<boolean> };
  /** Test seam; defaults to `decideSessionByRules`. */
  readonly sessionRules?: (
    input: SessionRulesInput,
  ) => Result<RulesSessionDecision, DomainError<"no-candidate">>;
  /** Files of a change's units, read at each decision of its main session; may reject. */
  readonly riskFiles: (subject: SessionSubject) => Promise<readonly string[]>;
  /** The app's secrets, removed from activity rows; read for each row. */
  readonly knownSecrets: () => readonly string[];
  /** Resolves symbolic links in a working directory, as the agent adapter does before a start. */
  readonly paths: { realpathOfDeepestExisting(path: string): Promise<string> };
  /** The change's phase and outcomes for effort requests. */
  readonly progress: ChangeProgress;
  readonly queue: Pick<InputQueue, "enqueue" | "get" | "list">;
  readonly delivery: Pick<InputDeliveryService, "deliver" | "requeue" | "watch" | "transfer">;
  readonly mcp: Pick<McpLibrary, "reportRuntimeTools" | "planSession">;
  readonly skills: Pick<SkillLibrary, "prepareSession">;
  readonly coreSkills: CoreSkillPaths;
  readonly tokens: Pick<SessionTokens, "issue" | "revoke">;
  readonly usage: UsagePort;
  readonly origin: McpOrigin;
  readonly profiles: { forAgent(a: WorkerAgent): AgentProfile };
  readonly clock: Clock;
  readonly ids: IdGenerator;
  readonly bus: EventBus;
  readonly logger: Logger;
  readonly tracer: Tracer;
  readonly timers: PoolTimers;
};
