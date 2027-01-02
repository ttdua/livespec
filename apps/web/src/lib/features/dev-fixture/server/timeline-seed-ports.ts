import type { ChangesService } from "@livespec/changes";
import type { Clock, DomainEvent, IdGenerator, ProjectId, UsagePort } from "@livespec/contracts";
import { publishAfterCommit } from "@livespec/contracts/app";
import type { Resolver } from "@livespec/di";
import type { DurableDocs } from "@livespec/durable-docs";
import type { InputQueue } from "@livespec/inputs";
import type { OrchestratorService } from "@livespec/orchestrator";
import type { RequestsService } from "@livespec/requests";
import type { UserAnswers } from "@livespec/requests/user";
import { sqliteReviewRepositories, type ReviewRepository } from "@livespec/reviews";
import type { ScoutsService } from "@livespec/scouts";
import {
  sqliteSessionRepository,
  type SessionPool,
  type SessionRepository,
  type ShapingSessions,
} from "@livespec/session-pool/server";
import type { ShapingsService } from "@livespec/shapings";
import { transact } from "@livespec/store";
import { sqliteUnitRepositories, type UnitRepository } from "@livespec/units";
import {
  ChangesToken,
  ClockToken,
  DurableDocsToken,
  EffectDispatcherToken,
  EventBusToken,
  IdGeneratorToken,
  InputQueueToken,
  LoggerToken,
  McpOriginToken,
  ModelPoolsToken,
  OrchestratorToken,
  RequestsToken,
  ScoutsToken,
  SessionPoolToken,
  ShapingSessionsToken,
  ShapingsToken,
  StoreToken,
  UsageToken,
  UserAnswersToken,
} from "#lib/server/composition/tokens.ts";
import { boardSeedPorts } from "./board-seed-ports.ts";
import type { BoardSeedPorts } from "./board-seed-steps.ts";
import type { FixtureAgent } from "./fixture-agent.ts";
import type { Handles } from "./handles.ts";
import { FIXTURE_AGENT_ID } from "./timeline-cleanup.ts";
import { usageSeedPorts } from "./usage-seed-ports.ts";
import { restoreFixturePricing } from "./usage-seed.ts";

/** At least as many as the app-wide session limit, so the agent never holds a seeded session back. */
const AGENT_SESSION_LIMIT = 20;

/** What the timeline seeds and drives run over. */
export type TimelineSeedPorts = Pick<
  BoardSeedPorts,
  "projects" | "gates" | "signals" | "tick" | "approveReview"
> & {
  changes: ChangesService;
  shapings: ShapingsService;
  requests: RequestsService;
  answers: Pick<UserAnswers, "answer" | "requestChanges">;
  docs: Pick<DurableDocs, "writeDelta" | "applyOnMerge">;
  orchestrator: Pick<OrchestratorService, "postUserMessage" | "postOrchestratorMessage">;
  scouts: Pick<ScoutsService, "open">;
  usage: Pick<UsagePort, "record">;
  units: UnitRepository;
  reviews: ReviewRepository;
  sessions: SessionRepository;
  shapingSessions: Pick<ShapingSessions, "ensure">;
  pool: SessionPool;
  inputs: Pick<InputQueue, "get" | "list" | "acknowledgeNext">;
  agent: FixtureAgent;
  clock: Pick<Clock, "now">;
  ids: IdGenerator;
  /** Adds the agent of the seeded sessions, without a model; `false` when it is there already. */
  addAgent(): Promise<boolean>;
  /** Lets the main sessions of the project's changes run in the pool. */
  usePool(projectId: ProjectId): void;
  /** Resumes the stored open sessions; needs the MCP origin, which the first request sets. */
  recover(): Promise<void>;
  /** Runs the effects that are due, so what a command left to them is done. */
  runEffects(): Promise<void>;
  /** Puts the prices of the fixture models in place. */
  restorePricing(): Promise<void>;
  /** Projects the events and publishes them, as a service does after its write. */
  publish(events: readonly DomainEvent[]): Promise<void>;
};

async function addAgent(scope: Resolver): Promise<boolean> {
  const added = await scope.resolve(ModelPoolsToken).addAgent({
    id: FIXTURE_AGENT_ID,
    command: "pi-acp",
    args: [],
    skillDelivery: "flag",
    sessionLimit: AGENT_SESSION_LIMIT,
  });
  if (!added.ok && added.error.code !== "agent-exists") throw new Error(added.error.message);
  return added.ok;
}

async function recover(scope: Resolver): Promise<void> {
  const origin = scope.resolve(McpOriginToken).get();
  if (origin === undefined) throw new Error("seedTimeline: the MCP origin is not set yet");
  await scope.resolve(SessionPoolToken).recover(origin);
}

/** Records and publishes the events, as a service does after its write. */
export async function publish(scope: Resolver, events: readonly DomainEvent[]): Promise<void> {
  await transact(scope.resolve(StoreToken), scope.resolve(ClockToken), async (uow) => {
    for (const event of events) uow.recordEvent(event);
  });
  await publishAfterCommit(scope.resolve(EventBusToken), events, scope.resolve(LoggerToken));
}

/** Binds the timeline seed ports to the services of an app scope. */
export function timelineSeedPorts(
  scope: Resolver,
  handles: Pick<Handles, "gates" | "signals" | "clock" | "agent" | "sessions">,
): TimelineSeedPorts {
  const store = scope.resolve(StoreToken);
  const board = boardSeedPorts(scope, handles);
  return {
    projects: board.projects,
    gates: board.gates,
    signals: board.signals,
    tick: () => board.tick(),
    approveReview: (id) => board.approveReview(id),
    changes: scope.resolve(ChangesToken),
    shapings: scope.resolve(ShapingsToken),
    requests: scope.resolve(RequestsToken),
    answers: scope.resolve(UserAnswersToken),
    docs: scope.resolve(DurableDocsToken),
    orchestrator: scope.resolve(OrchestratorToken),
    scouts: scope.resolve(ScoutsToken),
    usage: scope.resolve(UsageToken),
    units: sqliteUnitRepositories(store),
    reviews: sqliteReviewRepositories(store),
    sessions: sqliteSessionRepository(store),
    shapingSessions: scope.resolve(ShapingSessionsToken),
    pool: scope.resolve(SessionPoolToken),
    inputs: scope.resolve(InputQueueToken),
    agent: handles.agent,
    clock: handles.clock,
    ids: scope.resolve(IdGeneratorToken),
    addAgent: () => addAgent(scope),
    usePool: (projectId) => handles.sessions.usePool(projectId),
    recover: () => recover(scope),
    runEffects: () => scope.resolve(EffectDispatcherToken).wake(),
    restorePricing: () => restoreFixturePricing(usageSeedPorts(scope)),
    publish: (events) => publish(scope, events),
  };
}
