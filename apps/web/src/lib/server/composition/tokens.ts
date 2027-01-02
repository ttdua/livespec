import type {
  Clock,
  EventBus,
  GitPort,
  IdGenerator,
  Logger,
  Tracer,
  UsagePort,
  VerifyPort,
} from "@livespec/contracts";
import { token } from "@livespec/di";
import type {
  DeciderList,
  DeciderStore,
  DecidersTables,
  TuningService,
} from "@livespec/decider-system-one/server";
import type { ChangesService, ChangesTables, MainSessions } from "@livespec/changes";
import type { ShapingsService, ShapingsTables } from "@livespec/shapings";
import type { DocsTables, DurableDocs, SpecConcurrencySource } from "@livespec/durable-docs";
import type {
  AccountDirectory,
  ForgeConnections,
  ForgeTables,
  GiteaForgeFactory,
  GithubForgeFactory,
  ScopeCheck,
  TokenSource,
} from "@livespec/forge";
import type { ProjectForge, SessionTokens, ToolCalls, ToolRegistry } from "@livespec/mcp";
import type { McpTables } from "@livespec/mcp/server";
import type { EnvironmentProbe } from "#lib/features/environment/server/probe.ts";
import type { ConnectionsView } from "#lib/features/connections/server/connections-view.ts";
import type { CloneJobs } from "#lib/features/projects/server/clone-jobs.ts";
import type { RepositorySearch } from "#lib/features/projects/server/repository-search.ts";
import type { DialogDrafts } from "#lib/features/dialogs/server/drafts.repository.ts";
import type { DialogDraftsTables } from "#lib/features/dialogs/server/drafts.store.ts";
import type { DialogItemSources } from "#lib/features/dialogs/server/item-source.ts";
import type { RequestViewsService } from "#lib/features/requests/server/request-views.service.ts";
import type { DefineGateService } from "#lib/features/define-gate/server/define-gate.service.ts";
import type { PlanGateService } from "#lib/features/plan-gate/server/plan-gate.service.ts";
import type { ShapingReviewService } from "#lib/features/shaping-review/server/shaping-review.service.ts";
import type { SpecInit } from "#lib/features/settings/server/spec-init.ts";
import type { BoardStamps } from "#lib/features/board/server/board-stamps.ts";
import type { PoolsStamps } from "#lib/features/settings/server/pools-stamps.ts";
import type { BoardService } from "#lib/features/board/server/board.service.ts";
import type { ChatService } from "#lib/features/chat/server/chat.service.ts";
import type { ChatVersionCounters } from "#lib/features/chat/server/chat-version.ts";
import type { TimelineActions } from "#lib/features/timelines/server/timeline-actions.ts";
import type { TimelineStamps } from "#lib/features/timelines/server/timeline-stamps.ts";
import type { TimelineService } from "#lib/features/timelines/server/timeline.service.ts";
import type { SpecsService } from "#lib/features/specs/server/specs.service.ts";
import type { AttentionSource } from "#lib/features/shell/server/attention.ts";
import type { WaitingRequests } from "#lib/features/notifications/server/ports.ts";
import type { ConfigSettings } from "@livespec/config";
import type { InputDelivery, InputQueue, InputsTables, RoutingLog } from "@livespec/inputs";
import type {
  createOrchestratorModelSource,
  CredentialStore,
  ModelPools,
  PoolsTables,
} from "@livespec/model-pools/server";
import type { AppSettingsService, ProjectService, ProjectsTables } from "@livespec/projects";
import type { ReferenceSearch, ReferencesTables } from "@livespec/references/server";
import type { ForgeItemsService, ForgeItemsTables } from "@livespec/forge-items";
import type { RepoWorkspace, SpecsExport, VerifyRunner, VerifyTables } from "@livespec/repo-git";
import type { McpLibrary, McpLibraryTables } from "@livespec/mcp-library/server";
import type { ChangeIssuesRead, OrchestratorService } from "@livespec/orchestrator";
import type { OrchestratorTables } from "@livespec/orchestrator/server";
import type { PacksService, PacksTables } from "@livespec/packs";
import type { RequestsService, RequestsTables } from "@livespec/requests";
import type { UnitsService, UnitsTables } from "@livespec/units";
import type { ReviewsService, ReviewsTables } from "@livespec/reviews";
import type { ScoutsService, ScoutsTables } from "@livespec/scouts";
import type { FixLoopService, FixLoopTables } from "@livespec/fix-loop";
import type { ShippingService, ShippingTables } from "@livespec/shipping";
import type { UserAnswers } from "@livespec/requests/user";
import type { SessionsTables } from "@livespec/session-pool";
import type { AcpAgentSessions } from "@livespec/session-pool/acp";
import type { McpOrigin, SessionPool, ShapingSessions } from "@livespec/session-pool/server";
import type { SkillLibrary, SkillsTables } from "@livespec/skills/server";
import type { EffectDispatcher, openStore, OutboxRetention, OutboxTables } from "@livespec/store";
import type { FailedEffects } from "./wire-effects.ts";
import type { TracePropagator, WebTelemetry } from "@livespec/telemetry";
import type {
  RetentionSweep,
  UsagePrices,
  UsageReports,
  UsageSettingsService,
  UsageTables,
} from "@livespec/usage";

/** Tables of the app database; modules extend it with their own tables. */
export type AppDatabase = OutboxTables &
  ForgeTables &
  ProjectsTables &
  DocsTables &
  ReferencesTables &
  ForgeItemsTables &
  McpTables &
  InputsTables &
  PoolsTables &
  DecidersTables &
  UsageTables &
  SkillsTables &
  PacksTables &
  McpLibraryTables &
  DialogDraftsTables &
  VerifyTables &
  ChangesTables &
  SessionsTables &
  ShapingsTables &
  RequestsTables &
  UnitsTables &
  ReviewsTables &
  ScoutsTables &
  FixLoopTables &
  OrchestratorTables &
  ShippingTables;

/** The app database handle, as returned by `openStore`. */
export type Store = ReturnType<typeof openStore<AppDatabase>>;

export const StoreToken = token<Store>("Store");
export const ClockToken = token<Clock>("Clock");
export const IdGeneratorToken = token<IdGenerator>("IdGenerator");
export const LoggerToken = token<Logger>("Logger");
export const TracerToken = token<Tracer>("Tracer");
export const WebTelemetryToken = token<WebTelemetry>("WebTelemetry");
export const TracePropagatorToken = token<TracePropagator>("TracePropagator");
export const EventBusToken = token<EventBus>("EventBus");
export const ProjectsToken = token<ProjectService>("Projects");
export const AppSettingsToken = token<AppSettingsService>("AppSettings");
export const InputQueueToken = token<InputQueue>("InputQueue");
export const RoutingLogToken = token<RoutingLog>("RoutingLog");
export const AccountDirectoryToken = token<AccountDirectory>("AccountDirectory");
export const ForgeConnectionsToken = token<ForgeConnections>("ForgeConnections");
export const TokenSourceToken = token<TokenSource>("TokenSource");
export const GithubForgeFactoryToken = token<GithubForgeFactory>("GithubForgeFactory");
export const GiteaForgeFactoryToken = token<GiteaForgeFactory>("GiteaForgeFactory");
/** The project forge every consumer but the forge items service takes: its writes read the item again. */
export const ProjectForgeToken = token<ProjectForge>("ProjectForge");
/** The unwatched project forge; only the forge items service resolves it. */
export const PlainProjectForgeToken = token<ProjectForge>("PlainProjectForge");
export const ForgeItemsToken = token<ForgeItemsService>("ForgeItems");
export const EnvironmentProbeToken = token<EnvironmentProbe>("EnvironmentProbe");
export const ConnectionsViewToken = token<ConnectionsView>("ConnectionsView");
export const RepositorySearchToken = token<RepositorySearch>("RepositorySearch");
export const CloneJobsToken = token<CloneJobs>("CloneJobs");
export const ScopeCheckToken = token<ScopeCheck>("ScopeCheck");
export const GitToken = token<GitPort>("Git");
export const RepoWorkspaceToken = token<RepoWorkspace>("RepoWorkspace");
export const ReferenceSearchToken = token<ReferenceSearch>("ReferenceSearch");
export const SpecsExportToken = token<SpecsExport>("SpecsExport");
export const DurableDocsToken = token<DurableDocs>("DurableDocs");
/** The spec concurrency mode of the app; it reads nothing, so it may be asked inside a unit. */
export const SpecConcurrencyToken = token<SpecConcurrencySource>("SpecConcurrency");
export const ToolRegistryToken = token<ToolRegistry>("ToolRegistry");
export const SessionTokensToken = token<SessionTokens>("SessionTokens");
export const ToolCallsToken = token<ToolCalls>("ToolCalls");
export const McpHandlerToken = token<(request: Request) => Promise<Response>>("McpHandler");
export const ModelPoolsToken = token<ModelPools>("ModelPools");
export const DeciderStoreToken = token<DeciderStore>("DeciderStore");
export const DeciderListToken = token<DeciderList>("DeciderList");
export const UsageToken = token<UsagePort>("Usage");
export const UsageReportsToken = token<UsageReports>("UsageReports");
export const UsagePricesToken = token<UsagePrices>("UsagePrices");
export const UsageSettingsToken = token<UsageSettingsService>("UsageSettings");
export const RetentionSweepToken = token<RetentionSweep>("RetentionSweep");
export const SkillLibraryToken = token<SkillLibrary>("SkillLibrary");
export const ChangesToken = token<ChangesService>("Changes");
export const MainSessionsToken = token<MainSessions>("MainSessions");
export const ShapingsToken = token<ShapingsService>("Shapings");
export const EffectDispatcherToken = token<EffectDispatcher>("EffectDispatcher");
export const FailedEffectsToken = token<FailedEffects>("FailedEffects");
export const OutboxRetentionToken = token<OutboxRetention>("OutboxRetention");
export const PacksToken = token<PacksService>("Packs");
export const McpLibraryToken = token<McpLibrary>("McpLibrary");
export const DialogDraftsToken = token<DialogDrafts>("DialogDrafts");
export const DialogItemSourcesToken = token<DialogItemSources>("DialogItemSources");
export const AttentionSourceToken = token<AttentionSource>("AttentionSource");
export const VerifyToken = token<VerifyPort>("Verify");
export const VerifyRunnerToken = token<VerifyRunner>("VerifyRunner");
export const InputDeliveryToken = token<InputDelivery>("InputDelivery");
export const AgentSessionsToken = token<AcpAgentSessions>("AgentSessions");
export const McpOriginToken = token<McpOrigin>("McpOrigin");
export const SessionPoolToken = token<SessionPool>("SessionPool");
export const ShapingSessionsToken = token<ShapingSessions>("ShapingSessions");
export const RequestsToken = token<RequestsService>("Requests");
export const UserAnswersToken = token<UserAnswers>("UserAnswers");
export const RequestViewsToken = token<RequestViewsService>("RequestViews");
export const DefineGateToken = token<DefineGateService>("DefineGate");
export const PlanGateToken = token<PlanGateService>("PlanGate");
export const ShapingReviewToken = token<ShapingReviewService>("ShapingReview");
/** Change-event subscriptions of the requests service; disposal unsubscribes. */
export const RequestLifecycleToken = token<{ stop(): void }>("RequestLifecycle");
export const UnitsToken = token<UnitsService>("Units");
/** Change- and request-event subscriptions of the units service; disposal unsubscribes. */
export const UnitsLifecycleToken = token<{ stop(): void }>("UnitsLifecycle");
export const ReviewsToken = token<ReviewsService>("Reviews");
/** Request-event subscriptions of the reviews service; disposal unsubscribes. */
export const ReviewsLifecycleToken = token<{ stop(): void }>("ReviewsLifecycle");
export const ScoutsToken = token<ScoutsService>("Scouts");
export const FixLoopToken = token<FixLoopService>("FixLoop");
export const ShippingToken = token<ShippingService>("Shipping");
/** Publishes answered Ship gates and synchronises the shipments; disposal stops both. */
export const ShippingWatcherToken = token<{ start(): void; stop(): Promise<void> }>(
  "ShippingWatcher",
);
export const ConfigSettingsToken = token<ConfigSettings>("ConfigSettings");
export const SpecInitToken = token<SpecInit>("SpecInit");
export const TuningServiceToken = token<TuningService>("TuningService");
/** Decision-event subscription of the tuning service; disposal detaches, then drains the queue. */
export const TuningLifecycleToken = token<{ detach(): void; idle(): Promise<void> }>(
  "TuningLifecycle",
);
export const SpecsServiceToken = token<SpecsService>("SpecsService");
export const BoardStampsToken = token<BoardStamps>("BoardStamps");
export const PoolsStampsToken = token<PoolsStamps>("PoolsStamps");
export const BoardToken = token<BoardService>("Board");
export const ChatServiceToken = token<ChatService>("Chat");
/** Per-project live counters of the chat; disposal releases their event subscriptions. */
export const ChatVersionsToken = token<ChatVersionCounters>("ChatVersions");
export const TimelinesToken = token<TimelineService>("Timelines");
export const TimelineActionsToken = token<TimelineActions>("TimelineActions");
/** Live counters of the timeline dialogs; disposal releases their event subscriptions. */
export const TimelineStampsToken = token<TimelineStamps>("TimelineStamps");
export const WaitingRequestsToken = token<WaitingRequests>("WaitingRequests");
export const OrchestratorToken = token<OrchestratorService>("Orchestrator");
/** The merged read of each change's issues: routing links and approved Shapings. */
export const ChangeIssuesToken = token<ChangeIssuesRead>("ChangeIssues");
/** The orchestrator runtime of the app: opened by `startOrchestrator`, closed on dispose. */
export type OrchestratorRuntimeHolder = Readonly<{
  /** Opens the runtime, connects the service to it and subscribes the project events. */
  open(): Promise<void>;
  /** Releases the event subscriptions, then closes the harness and its storage. */
  close(): Promise<void>;
}>;
export const OrchestratorRuntimeToken = token<OrchestratorRuntimeHolder>("OrchestratorRuntime");

/** The livespec-owned orchestrator API keys. */
export const OrchestratorCredentialsToken = token<CredentialStore>("OrchestratorCredentials");
/** The orchestrator's model source over the registered providers and the pool. */
export const OrchestratorModelSourceToken =
  token<ReturnType<typeof createOrchestratorModelSource>>("OrchestratorModelSource");
