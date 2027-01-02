import {
  createChangesService,
  sqliteChangeRepositories,
  changeItemSource,
  type ChangesServiceDeps,
  type ChangeUnits,
  type GateStatus,
  type MainSessions,
  type PhaseEntries,
  type PhaseExitCheck,
  type StatusSignalSource,
  type StuckRequests,
} from "@livespec/changes";
import type { SystemOneTransport } from "@livespec/decider-system-one/server";
import { createConnectionsView } from "#lib/features/connections/server/connections-view.ts";
import type { EnvironmentProbe } from "#lib/features/environment/server/probe.ts";
import { createCloneJobs } from "#lib/features/projects/server/clone-jobs.ts";
import { createCloneJobStore } from "#lib/features/projects/server/clone-job-store.ts";
import { subscribeCloneProgress } from "#lib/features/projects/server/clone-progress.ts";
import type { ForgeFactories } from "#lib/features/projects/server/forge-of.ts";
import { createRepositorySearch } from "#lib/features/projects/server/repository-search.ts";
import { createDialogDrafts } from "#lib/features/dialogs/server/drafts.repository.ts";
import type { DialogItemSources } from "#lib/features/dialogs/server/item-source.ts";
import { changeNamesFrom } from "#lib/features/specs/server/change-names.ts";
import { createSpecDialogSources } from "#lib/features/specs/server/doc-item-source.ts";
import { createBoardStamps } from "#lib/features/board/server/board-stamps.ts";
import { createPoolsStamps } from "#lib/features/settings/server/pools-stamps.ts";
import { createBoardService, type BoardService } from "#lib/features/board/server/board.service.ts";
import { createSpecsService } from "#lib/features/specs/server/specs.service.ts";
import type { AttentionSource } from "#lib/features/shell/server/attention.ts";
import { createChatItemSource } from "#lib/features/chat/server/chat-item-source.ts";
import type { ChatService } from "#lib/features/chat/server/chat.service.ts";
import type { ChatVersionCounters } from "#lib/features/chat/server/chat-version.ts";
import { createRequestItemSource } from "#lib/features/requests/server/request-item-source.ts";
import { createTimelineSources } from "#lib/features/timelines/server/item-sources.ts";
import type { TimelineService } from "#lib/features/timelines/server/timeline.service.ts";
import {
  type Clock,
  type EventBus,
  type GitPort,
  type IdGenerator,
  type Logger,
  type Tracer,
  type UsagePort,
  type VerifyPort,
} from "@livespec/contracts";
import { createRegistry, singleton, value, type Resolver, type Scope } from "@livespec/di";
import {
  createDocsRepository,
  createDurableDocs,
  fixedSpecConcurrency,
} from "@livespec/durable-docs";
import { docItemSource } from "@livespec/durable-docs/server";
import {
  createAccountDirectory,
  createConnectionRepository,
  createForgeConnections,
  createGiteaForgeFactory,
  createGithubForgeFactory,
  createScopeCheck,
  createTokenSource,
  type ForgeAdapters,
} from "@livespec/forge";
import {
  createInputQueue,
  createRoutingLog,
  sqliteInputsRepositories,
  type InputsDeps,
} from "@livespec/inputs";
import type { ModelRegistry } from "@livespec/model-pools";
import {
  createAcpProbe,
  createModelPools,
  httpProviderModelCatalog,
  piBuiltinCatalog,
  type CredentialStore,
  type ProviderModelCatalog,
  piModelRegistry,
  sqlitePoolsRepository,
  type AgentProbe,
} from "@livespec/model-pools/server";
import {
  createAppSettingsService,
  createProjectService,
  sqliteRepositories,
  type OrchestratorModelGuard,
  type ProjectService,
} from "@livespec/projects";
import type { ProjectForge, StatusReader } from "@livespec/mcp";
import {
  createReferenceSearch,
  createReferencesProjector,
  type ItemSource,
  type ReferenceSearch,
} from "@livespec/references/server";
import {
  createVerifyRunner,
  RepoWorkspace,
  SpecsExport,
  type DependencyLinker,
} from "@livespec/repo-git";
import { InMemorySecretSource } from "@livespec/mcp-library/fakes";
import type { McpProbe, SecretSource } from "@livespec/mcp-library";
import {
  createPacksService,
  createPackSkills,
  sqliteRepository as sqlitePacksRepository,
  type HolderSource,
} from "@livespec/packs";
import { createMcpLibrary, sdkMcpProbe } from "@livespec/mcp-library/server";
import type { AgentSkillScanner, PackSkills, SourceFetcher } from "@livespec/skills";
import {
  bunSkillCodec,
  createMaterialiser,
  createSkillLibrary,
  createSourceFetcher,
  fsAgentSkillScanner,
  fsSkillLinks,
  gitLinkExcludes,
} from "@livespec/skills/server";
import { shapingItemSource, sqliteShapingRepositories } from "@livespec/shapings";
import { forgeItemSource } from "@livespec/forge-items";
import {
  type PlanApprovals,
  requestItemSource,
  type DefineGateConditions,
  type ReviewFindings,
} from "@livespec/requests";
import { sqliteUnitRepositories, unitItemSource, type UnitReviews } from "@livespec/units";
import { findingItemSource } from "@livespec/reviews";
import { scoutSurveyItemSource } from "@livespec/scouts";
import type { AcpAgentSessions, AgentSandbox } from "@livespec/session-pool/acp";
import type { PoolTimers, SessionScratch } from "@livespec/session-pool/server";
import { attachProjectors, listFailedEffects, type Scheduler } from "@livespec/store";
import {
  noopPropagator,
  noopWebTelemetry,
  type DaemonTelemetry,
  type TracePropagator,
  type WebTelemetry,
} from "@livespec/telemetry";
import {
  createRetentionSweep,
  createUsageFactsProjector,
  createUsagePrices,
  createUsageReports,
  createUsageSettings,
  piPriceCatalog,
  SqliteUsage,
  type PriceCatalog,
  type UsageDeps,
  type UsageReports,
} from "@livespec/usage";
import {
  AccountDirectoryToken,
  AppSettingsToken,
  ChangesToken,
  MainSessionsToken,
  ShapingsToken,
  CloneJobsToken,
  ClockToken,
  ConnectionsViewToken,
  EnvironmentProbeToken,
  RepositorySearchToken,
  DialogDraftsToken,
  DialogItemSourcesToken,
  DurableDocsToken,
  EffectDispatcherToken,
  EventBusToken,
  ForgeConnectionsToken,
  GitToken,
  GiteaForgeFactoryToken,
  GithubForgeFactoryToken,
  IdGeneratorToken,
  InputQueueToken,
  LoggerToken,
  McpLibraryToken,
  ModelPoolsToken,
  OrchestratorCredentialsToken,
  PacksToken,
  ProjectsToken,
  ReferenceSearchToken,
  RequestViewsToken,
  RepoWorkspaceToken,
  RetentionSweepToken,
  SpecConcurrencyToken,
  SpecsExportToken,
  RoutingLogToken,
  ScopeCheckToken,
  BoardStampsToken,
  PoolsStampsToken,
  BoardToken,
  TimelineStampsToken,
  TimelinesToken,
  ChangeIssuesToken,
  SpecsServiceToken,
  SessionPoolToken,
  SkillLibraryToken,
  StoreToken,
  TokenSourceToken,
  TracePropagatorToken,
  TracerToken,
  UsagePricesToken,
  UsageReportsToken,
  UsageSettingsToken,
  UsageToken,
  VerifyRunnerToken,
  VerifyToken,
  WebTelemetryToken,
  type AppDatabase,
  type Store,
} from "./tokens.ts";
import { lateResolver } from "./late-resolver.ts";
import { guardedProjectUnitsOf, holderSourcesOf } from "./guarded-projects.ts";
import { phaseEntriesOf } from "./phase-entries.ts";
import { planRevisionsOf } from "./change-units.ts";
import { inputSinkOf, packFlowsOf, projectRulesOf, specDeltasOf } from "./changes-adapters.ts";
import { bindDeciders } from "./wire-deciders.ts";
import type { ConfigSettings } from "@livespec/config";
import type { SpecInit } from "#lib/features/settings/server/spec-init.ts";
import { bindMcp } from "./wire-mcp.ts";
import { bindForgeItems } from "./wire-forge-items.ts";
import { bindSettings, decorated, type SettingsDecorators } from "./wire-settings.ts";
import { bindRequests, requestAdaptersOf } from "./wire-requests.ts";
import { bindRequestDialog } from "./wire-request-dialog.ts";
import { bindReviewViews } from "./wire-review-views.ts";
import { bindSessions, poolMainSessionsOf } from "./wire-sessions.ts";
import { bindNotifications, type NotificationAdapters } from "./wire-notifications.ts";
import { bindScouts } from "./wire-scouts.ts";
import { bindFixLoop } from "./wire-fix-loop.ts";
import { bindSessionStart } from "./wire-session-start.ts";
import { bindShapingSessions } from "./wire-shaping-sessions.ts";
import { withDraftReferences } from "./change-agent/draft-references.ts";
import { bindShapings, type ShapingAdapters } from "./wire-shapings.ts";
import { bindUnits, unitsExitCheck } from "./wire-units.ts";
import { bindShipping, shippingExitCheck } from "./wire-shipping.ts";
import { bindReviews, incomingFindingsOf, reviewsExitCheck } from "./wire-reviews.ts";
import { bindOrchestrator } from "./wire-orchestrator.ts";
import { modelGuardOf, modelUsageOf } from "./wire-orchestrator-providers.ts";
import { bindChat } from "./wire-chat.ts";
import { bindTimelines } from "./wire-timelines.ts";
import { bindEffects, type EffectHandlerContribution } from "./wire-effects.ts";

export interface AppAdapters extends ShapingAdapters, NotificationAdapters {
  store: Store;
  clock: Clock;
  ids: IdGenerator;
  bus: EventBus;
  logger: Logger & { close?(): void };
  tracer: Tracer;
  forge: ForgeAdapters;
  /** Absent → the real GitHub and Gitea factories. */
  forgeFactories?: ForgeFactories;
  /** Reads facts about the host machine. */
  environment: EnvironmentProbe;
  /** Wraps the project service where `ProjectsToken` is bound; absent → unchanged. */
  wrapProjects?: (s: ProjectService) => ProjectService;
  git: GitPort;
  /** Runs verify commands. */
  verify: VerifyPort;
  /** Links dependency directories into temporary base worktrees. */
  linker: DependencyLinker;
  /** Secrets redacted from verify output, read on every run. */
  knownSecrets: () => readonly string[];
  /** Sources that feed the reference index; absent → none. */
  referenceSources?: readonly ItemSource<AppDatabase>[];
  /** Status of change and Shaping subjects; absent → the app's readers of both. */
  statusReader?: StatusReader;
  /** The orchestrator's pi-durable file, `<dataDir>/orchestrator.db`; absent → `startOrchestrator` fails. */
  orchestratorDbPath?: string;
  /** Absent → the production project forge over the project's connection. */
  projectForge?: ProjectForge;
  /** Absent → the real ACP probe. */
  agentProbe?: AgentProbe;
  /** Absent → pi's model catalog. */
  modelRegistry?: ModelRegistry;
  /** The orchestrator key file; absent (and no `orchestratorCredentials`) → resolving the key store fails. */
  orchestratorCredentialsPath?: string;
  /** Absent → the file store at `orchestratorCredentialsPath`. */
  orchestratorCredentials?: CredentialStore;
  /** Absent → the HTTP discovery of custom providers. */
  providerCatalog?: ProviderModelCatalog;
  /** Absent → a guard over the orchestrator pool. */
  orchestratorModelGuard?: OrchestratorModelGuard;
  /** Skill library storage root, the user's home and optional overrides. */
  skills: {
    root: string;
    home: string;
    /** Extra folders folder sources may read from, besides `home`. */
    folderRoots?: readonly string[];
    fetcher?: SourceFetcher;
    pack?: PackSkills;
    scanner?: AgentSkillScanner;
  };
  /** Absent secrets → none resolve; absent probe → the SDK probe. */
  mcpLibrary?: { secrets?: SecretSource; probe?: McpProbe };
  /** Absent → no-op web telemetry and propagator; present → its `tracer` replaces `tracer`. */
  telemetry?: DaemonTelemetry;
  /** Absent → pi's model catalog. */
  priceCatalog?: PriceCatalog;
  /** Effect handlers after those of the modules; a kind a module already handles fails composition. */
  effectHandlers?: readonly EffectHandlerContribution[];
  /** Absent → the default timer-based scheduler (retention sweep, outbox retention and effects dispatcher). */
  scheduler?: Scheduler;
  /** Dialog item sources by kind; absent → none. */
  dialogItemSources?: DialogItemSources;
  /** Work that holds a project: blocks its delete and pack switch; absent → none. Read inside transactions: must not query the store. */
  holderSources?: readonly HolderSource[];
  /** Opens the main session of a change; absent → the session pool's main sessions. */
  mainSessions?: MainSessions;
  /** Agent sessions of the pool; absent → the ACP adapter spawning the pool's agent commands. */
  agentSessions?: AcpAgentSessions;
  /** Waits out the delay of a Shaping session replacement; absent → `systemTimers`. */
  shapingSessionTimers?: PoolTimers;
  /** The app's data directory, locked for read-only sessions; absent (and no `sessionScratch`) → they fail to start. */
  dataDir?: string;
  /** Locks read-only sessions in; absent → the sandbox of the operating system. */
  agentSandbox?: AgentSandbox;
  /** Writable folders of read-only sessions; absent → folders under the projects root. */
  sessionScratch?: SessionScratch;
  /** Telemetry variables for the spawned agents (`piAcpEnv`); absent → none. */
  agentTelemetryEnv?: Record<string, string>;
  /** Gate approvals and escalations; absent → the requests service's gates. */
  gateStatus?: GateStatus;
  /** What an approval of a Define gate asks; absent → the stored change document and delta. */
  gateConditions?: DefineGateConditions;
  /** Extra phase exit checks; absent → none. */
  phaseExitChecks?: readonly PhaseExitCheck[];
  /** Test override; Task 3 renders from the pinned pack by default. */
  phaseEntries?: PhaseEntries;
  /** Replaces the units exit check (dev fixtures only); absent → the units service's check. */
  unitsExitCheck?: PhaseExitCheck;
  /** Replaces the reviews exit check (dev fixtures only); absent → the reviews service's check. */
  reviewsExitCheck?: PhaseExitCheck;
  /** Status signal sources after the requests service's `open-request`; absent → none. */
  statusSignals?: readonly StatusSignalSource[];
  /** The transaction of every changes command; absent → the adapter over the app store. */
  changeUnits?: ChangeUnits;
  /** Answers of the Stuck requests; absent → the requests service's answers. */
  stuckRequests?: StuckRequests;
  /** Review findings the gates check; absent → the reviews service's review findings. */
  reviewFindings?: ReviewFindings;
  /** Wraps the plan approval bound to the answer's transaction; absent → the units check. */
  decoratePlanApprovals?: (real: PlanApprovals) => PlanApprovals;
  /** Per-unit review state the unit statuses read; absent → the reviews service's unit reviews. */
  unitReviews?: UnitReviews;
  /** Absent → the count of waiting requests. */
  attention?: AttentionSource;
  /** The `config.toml` settings service; absent → resolving `ConfigSettingsToken` fails. */
  configSettings?: ConfigSettings;
  /** Absent → `unavailableSpecInit`. */
  specInit?: SpecInit;
  /** Dev seam wrapping settings services (call counters); absent (and absent in the binary) → the plain services. */
  decorateSettingsServices?: SettingsDecorators;
  /** Dev seam wrapping the usage reports; absent (and absent in the binary) → the plain reports. */
  decorateUsageReports?: (reports: UsageReports) => UsageReports;
  /** Dev seam wrapping the board service; absent (and absent in the binary) → the plain service. */
  decorateBoardService?: (service: BoardService) => BoardService;
  /** Dev seam wrapping the chat service (call counters); absent (and absent in the binary) → the plain service. */
  decorateChatService?: (service: ChatService) => ChatService;
  /** Dev seam wrapping the chat version counters (stream-read counter); absent → the plain counters. */
  decorateChatVersions?: (counters: ChatVersionCounters) => ChatVersionCounters;
  /** Dev seam wrapping the timelines service (call counters); absent (and absent in the binary) → the plain service. */
  decorateTimelineService?: (service: TimelineService) => TimelineService;
  /** Dev seam wrapping the reference search (call counters); absent (and absent in the binary) → the plain search. */
  decorateReferenceSearch?: (search: ReferenceSearch) => ReferenceSearch;
  /** Process environment that decider entries read their keys from; absent → empty. */
  env?: Readonly<Record<string, string | undefined>>;
  /** Absent → the platform `fetch`. */
  systemOneTransport?: SystemOneTransport;
}

/**
 * Binds the adapters and services. Disposal runs in reverse binding order: the store is bound first
 * so it is disposed last, and telemetry right after it so it flushes after every adapter that logs
 * or traces.
 */
export function wireApp(a: AppAdapters): Scope {
  const t = a.telemetry;
  const repo = createConnectionRepository(a.store);
  const packsRepo = sqlitePacksRepository(a.store);
  const holderSources = holderSourcesOf(
    {
      changes: sqliteChangeRepositories(a.store),
      shapings: sqliteShapingRepositories(a.store),
    },
    a.holderSources ?? [],
  );
  attachProjectors(a.store, [
    createReferencesProjector<AppDatabase>(
      [
        forgeItemSource,
        requestItemSource,
        unitItemSource,
        findingItemSource,
        scoutSurveyItemSource,
        changeItemSource,
        shapingItemSource,
        docItemSource,
        ...(a.referenceSources ?? []),
      ],
      (index) => index,
    ),
    createUsageFactsProjector(),
  ]);
  const inputsDeps = (r: Resolver): InputsDeps => ({
    db: r.resolve(StoreToken),
    repos: sqliteInputsRepositories,
    clock: r.resolve(ClockToken),
    ids: r.resolve(IdGeneratorToken),
    bus: r.resolve(EventBusToken),
    logger: r.resolve(LoggerToken),
    tracer: r.resolve(TracerToken),
  });
  const usageDeps = (r: Resolver): UsageDeps => ({
    db: r.resolve(StoreToken),
    catalog: a.priceCatalog ?? piPriceCatalog(),
    clock: r.resolve(ClockToken),
    bus: r.resolve(EventBusToken),
    ids: r.resolve(IdGeneratorToken),
    logger: r.resolve(LoggerToken),
    tracer: r.resolve(TracerToken),
  });
  const late = lateResolver();
  let unsubscribeClones: () => void = () => {};
  const changesDepsOf = (r: Resolver): ChangesServiceDeps => {
    const pool = r.resolve(SessionPoolToken);
    return {
      db: r.resolve(StoreToken),
      repos: sqliteChangeRepositories,
      flows: packFlowsOf(r.resolve(PacksToken), packsRepo),
      projects: projectRulesOf(r.resolve(ProjectsToken)),
      deltas: specDeltasOf(r.resolve(DurableDocsToken)),
      ...requestAdaptersOf(r, a),
      plans: planRevisionsOf(sqliteUnitRepositories(r.resolve(StoreToken))),
      exitChecks: [
        a.unitsExitCheck ?? unitsExitCheck(r),
        a.reviewsExitCheck ?? reviewsExitCheck(r),
        shippingExitCheck(r),
        ...(a.phaseExitChecks ?? []),
      ],
      sessions: r.resolve(MainSessionsToken),
      inputs: inputSinkOf(r.resolve(InputQueueToken), () => pool),
      incoming: incomingFindingsOf(r),
      phaseEntries:
        a.phaseEntries ??
        phaseEntriesOf({
          packs: packsRepo,
          materialiser: createMaterialiser(a.skills.root),
          codec: bunSkillCodec,
        }),
      clock: r.resolve(ClockToken),
      ids: r.resolve(IdGeneratorToken),
      bus: r.resolve(EventBusToken),
      logger: r.resolve(LoggerToken),
      tracer: r.resolve(TracerToken),
    };
  };
  const base = createRegistry()
    .bind(StoreToken, value(a.store, { dispose: (db) => db.destroy() }))
    .bind(
      WebTelemetryToken,
      value<WebTelemetry>(t?.web ?? noopWebTelemetry, { dispose: () => t?.close() }),
    )
    .bind(TracePropagatorToken, value<TracePropagator>(t?.propagator ?? noopPropagator))
    .bind(ClockToken, value(a.clock))
    .bind(IdGeneratorToken, value(a.ids))
    .bind(EventBusToken, value(a.bus))
    .bind(LoggerToken, value<Logger>(a.logger, { dispose: () => a.logger.close?.() }))
    .bind(TracerToken, value(t?.tracer ?? a.tracer))
    .bind(
      ProjectsToken,
      singleton((r) => {
        const projects = createProjectService({
          db: r.resolve(StoreToken),
          repos: sqliteRepositories,
          clock: r.resolve(ClockToken),
          ids: r.resolve(IdGeneratorToken),
          bus: r.resolve(EventBusToken),
          logger: r.resolve(LoggerToken),
          tracer: r.resolve(TracerToken),
          guarded: guardedProjectUnitsOf({
            store: r.resolve(StoreToken),
            clock: r.resolve(ClockToken),
            extraSources: a.holderSources ?? [],
          }),
          modelGuard: modelGuardOf(r, a),
        });
        return decorated(
          a.decorateSettingsServices?.projects,
          a.wrapProjects?.(projects) ?? projects,
        );
      }),
    )
    .bind(
      PacksToken,
      singleton((r) =>
        decorated(
          a.decorateSettingsServices?.packs,
          createPacksService({
            repo: packsRepo,
            fetcher: a.skills.fetcher ?? createSourceFetcher(),
            codec: bunSkillCodec,
            projects: {
              workflowPackOf: async (id) => {
                const found = await r.resolve(ProjectsToken).get(id);
                return found.ok ? found.value.settings.value.workflowPack : undefined;
              },
            },
            holderSources,
            clock: r.resolve(ClockToken),
            logger: r.resolve(LoggerToken),
            tracer: r.resolve(TracerToken),
          }),
        ),
      ),
    )
    .bind(
      MainSessionsToken,
      singleton((r) => a.mainSessions ?? poolMainSessionsOf(r)),
    )
    .bind(
      ChangesToken,
      singleton((r) => createChangesService(changesDepsOf(r))),
    )
    .bind(
      AppSettingsToken,
      singleton((r) =>
        createAppSettingsService({
          db: r.resolve(StoreToken),
          repos: sqliteRepositories,
          clock: r.resolve(ClockToken),
          ids: r.resolve(IdGeneratorToken),
          bus: r.resolve(EventBusToken),
          logger: r.resolve(LoggerToken),
          tracer: r.resolve(TracerToken),
        }),
      ),
    )
    .bind(
      InputQueueToken,
      singleton((r) => createInputQueue(inputsDeps(r))),
    )
    .bind(
      RoutingLogToken,
      singleton((r) => createRoutingLog(inputsDeps(r))),
    )
    .bind(
      AccountDirectoryToken,
      singleton(() => createAccountDirectory({ gh: a.forge.gh, tea: a.forge.tea })),
    )
    .bind(
      ForgeConnectionsToken,
      singleton((r) =>
        createForgeConnections({
          directory: r.resolve(AccountDirectoryToken),
          repo,
          clock: a.clock,
          logger: a.logger,
          bus: r.resolve(EventBusToken),
          ids: r.resolve(IdGeneratorToken),
        }),
      ),
    )
    .bind(
      TokenSourceToken,
      singleton(
        () =>
          createTokenSource({
            gh: a.forge.gh,
            tea: a.forge.tea,
            clock: a.clock,
            logger: a.logger,
            knownTokens: a.forge.knownTokens,
          }),
        { dispose: (tokens) => tokens.clear() },
      ),
    )
    .bind(
      GithubForgeFactoryToken,
      singleton(
        (r) =>
          a.forgeFactories?.github ??
          createGithubForgeFactory({
            tokens: r.resolve(TokenSourceToken),
            knownTokens: a.forge.knownTokens,
            clock: a.clock,
            logger: a.logger,
            tracer: r.resolve(TracerToken),
          }),
      ),
    )
    .bind(
      GiteaForgeFactoryToken,
      singleton(
        (r) =>
          a.forgeFactories?.gitea ??
          createGiteaForgeFactory({
            tokens: r.resolve(TokenSourceToken),
            knownTokens: a.forge.knownTokens,
            clock: a.clock,
            logger: a.logger,
            tracer: r.resolve(TracerToken),
          }),
      ),
    )
    .bind(
      ScopeCheckToken,
      singleton((r) =>
        createScopeCheck({
          tokens: r.resolve(TokenSourceToken),
          githubScopes: a.forge.githubScopes,
          giteaProbe: a.forge.giteaProbe,
          logger: a.logger,
          repo,
          clock: a.clock,
          bus: r.resolve(EventBusToken),
          ids: r.resolve(IdGeneratorToken),
        }),
      ),
    )
    .bind(EnvironmentProbeToken, value(a.environment))
    .bind(
      ConnectionsViewToken,
      singleton((r) =>
        createConnectionsView({
          directory: r.resolve(AccountDirectoryToken),
          connections: r.resolve(ForgeConnectionsToken),
          scopeCheck: r.resolve(ScopeCheckToken),
          bus: r.resolve(EventBusToken),
        }),
      ),
    )
    .bind(
      RepositorySearchToken,
      singleton((r) =>
        createRepositorySearch({
          connections: r.resolve(ForgeConnectionsToken),
          factories: {
            github: r.resolve(GithubForgeFactoryToken),
            gitea: r.resolve(GiteaForgeFactoryToken),
          },
          clock: r.resolve(ClockToken),
        }),
      ),
    )
    .bind(
      ReferenceSearchToken,
      singleton((r) => {
        const search = withDraftReferences(
          createReferenceSearch({ db: r.resolve(StoreToken), tracer: r.resolve(TracerToken) }),
          {
            changes: sqliteChangeRepositories(r.resolve(StoreToken)),
            docs: r.resolve(DurableDocsToken),
            plans: sqliteUnitRepositories(r.resolve(StoreToken)),
          },
        );
        return a.decorateReferenceSearch === undefined ? search : a.decorateReferenceSearch(search);
      }),
    );
  const registry = bindDeciders(bindMcp(bindForgeItems(base, a), a), a)
    .bind(GitToken, value(a.git))
    .bind(
      RepoWorkspaceToken,
      singleton(
        (r) =>
          new RepoWorkspace({
            git: r.resolve(GitToken),
            logger: r.resolve(LoggerToken),
            tracer: r.resolve(TracerToken),
            bus: r.resolve(EventBusToken),
            clock: r.resolve(ClockToken),
            ids: r.resolve(IdGeneratorToken),
          }),
      ),
    )
    .bind(
      CloneJobsToken,
      singleton(
        (r) => {
          const store = createCloneJobStore();
          const stop = subscribeCloneProgress(r.resolve(EventBusToken), store);
          const jobs = createCloneJobs({
            store,
            tokens: r.resolve(TokenSourceToken),
            workspace: r.resolve(RepoWorkspaceToken),
            projects: r.resolve(ProjectsToken),
            logger: r.resolve(LoggerToken),
          });
          unsubscribeClones = stop;
          return jobs;
        },
        {
          dispose: async (jobs) => {
            unsubscribeClones();
            await jobs.reset();
          },
        },
      ),
    )
    .bind(VerifyToken, value(a.verify))
    .bind(
      VerifyRunnerToken,
      singleton(
        (r) =>
          createVerifyRunner({
            db: r.resolve(StoreToken),
            workspace: r.resolve(RepoWorkspaceToken),
            verify: r.resolve(VerifyToken),
            linker: a.linker,
            bus: r.resolve(EventBusToken),
            clock: r.resolve(ClockToken),
            ids: r.resolve(IdGeneratorToken),
            signals: r.resolve(InputQueueToken),
            knownSecrets: a.knownSecrets,
            logger: r.resolve(LoggerToken),
            tracer: r.resolve(TracerToken),
          }),
        { dispose: (runner) => runner.stop() },
      ),
    )
    .bind(SpecConcurrencyToken, value(fixedSpecConcurrency("lock")))
    .bind(
      DurableDocsToken,
      singleton((r) =>
        createDurableDocs({
          repo: createDocsRepository(a.store, a.clock),
          concurrency: r.resolve(SpecConcurrencyToken),
          clock: a.clock,
          ids: a.ids,
          logger: a.logger,
          tracer: a.tracer,
          bus: a.bus,
        }),
      ),
    )
    .bind(
      SpecsExportToken,
      singleton(
        (r) =>
          new SpecsExport({
            source: r.resolve(DurableDocsToken),
            workspace: r.resolve(RepoWorkspaceToken),
            bus: r.resolve(EventBusToken),
            ids: r.resolve(IdGeneratorToken),
            clock: r.resolve(ClockToken),
            logger: r.resolve(LoggerToken),
            tracer: r.resolve(TracerToken),
          }),
      ),
    )
    .bind(
      ModelPoolsToken,
      singleton((r) =>
        decorated(
          a.decorateSettingsServices?.pools,
          createModelPools({
            repo: sqlitePoolsRepository(a.store),
            probe: a.agentProbe ?? createAcpProbe(),
            registry: a.modelRegistry ?? piModelRegistry(),
            limits: async () => (await r.resolve(AppSettingsToken).get()).value.limits,
            clock: a.clock,
            logger: a.logger,
            tracer: a.tracer,
            bus: r.resolve(EventBusToken),
            ids: r.resolve(IdGeneratorToken),
            credentials: r.resolve(OrchestratorCredentialsToken),
            catalog: a.providerCatalog ?? httpProviderModelCatalog(),
            usage: modelUsageOf(r),
            builtin: piBuiltinCatalog(),
          }),
        ),
      ),
    )
    .bind(
      UsageToken,
      singleton<UsagePort>((r) => new SqliteUsage(r.resolve(StoreToken))),
    )
    .bind(
      UsageReportsToken,
      singleton((r) => {
        const reports = createUsageReports(usageDeps(r));
        return a.decorateUsageReports === undefined ? reports : a.decorateUsageReports(reports);
      }),
    )
    .bind(
      UsagePricesToken,
      singleton((r) => createUsagePrices(usageDeps(r))),
    )
    .bind(
      UsageSettingsToken,
      singleton((r) => createUsageSettings(usageDeps(r))),
    )
    .bind(
      RetentionSweepToken,
      singleton(
        (r) =>
          createRetentionSweep({
            ...usageDeps(r),
            ...(a.scheduler === undefined ? {} : { scheduler: a.scheduler }),
          }),
        {
          dispose: (s) => s.stop(),
        },
      ),
    )
    .bind(
      SkillLibraryToken,
      singleton((r) =>
        decorated(
          a.decorateSettingsServices?.skills,
          createSkillLibrary({
            db: r.resolve(StoreToken),
            fetcher:
              a.skills.fetcher ??
              createSourceFetcher({
                folderRoots: [a.skills.home, ...(a.skills.folderRoots ?? [])],
              }),
            materialiser: createMaterialiser(a.skills.root),
            links: fsSkillLinks(a.skills.root),
            excludes: gitLinkExcludes(r.resolve(GitToken)),
            scanner:
              a.skills.scanner ??
              fsAgentSkillScanner({
                home: a.skills.home,
                skillsRoot: a.skills.root,
                codec: bunSkillCodec,
                logger: r.resolve(LoggerToken),
              }),
            pack: a.skills.pack ?? createPackSkills(packsRepo),
            codec: bunSkillCodec,
            clock: r.resolve(ClockToken),
            logger: r.resolve(LoggerToken),
            tracer: r.resolve(TracerToken),
          }),
        ),
      ),
    )
    .bind(
      McpLibraryToken,
      singleton((r) =>
        decorated(
          a.decorateSettingsServices?.mcp,
          createMcpLibrary({
            db: r.resolve(StoreToken),
            secrets: a.mcpLibrary?.secrets ?? new InMemorySecretSource({}),
            probe: a.mcpLibrary?.probe ?? sdkMcpProbe({ logger: r.resolve(LoggerToken) }),
            projects: { exists: async (id) => (await r.resolve(ProjectsToken).get(id)).ok },
            clock: r.resolve(ClockToken),
            logger: r.resolve(LoggerToken),
            tracer: r.resolve(TracerToken),
          }),
        ),
      ),
    )
    .bind(
      DialogDraftsToken,
      singleton((r) => createDialogDrafts(r.resolve(StoreToken), r.resolve(ClockToken))),
    )
    .bind(
      SpecsServiceToken,
      singleton((r) =>
        createSpecsService({
          docs: r.resolve(DurableDocsToken),
          names: changeNamesFrom(r.resolve(ChangesToken)),
        }),
      ),
    )
    .bind(
      BoardStampsToken,
      singleton((r) => createBoardStamps(r.resolve(EventBusToken), crypto.randomUUID()), {
        dispose: (stamps) => stamps.dispose(),
      }),
    )
    .bind(
      PoolsStampsToken,
      singleton((r) => createPoolsStamps(r.resolve(EventBusToken), crypto.randomUUID()), {
        dispose: (stamps) => stamps.dispose(),
      }),
    )
    .bind(
      BoardToken,
      singleton((r) => {
        const board = createBoardService({
          changes: r.resolve(ChangesToken),
          shapings: r.resolve(ShapingsToken),
          changeIssues: r.resolve(ChangeIssuesToken),
          packs: r.resolve(PacksToken),
          stamps: r.resolve(BoardStampsToken),
        });
        return a.decorateBoardService === undefined ? board : a.decorateBoardService(board);
      }),
    )
    .bind(
      DialogItemSourcesToken,
      singleton<DialogItemSources>(
        (r) =>
          new Map([
            ...(a.dialogItemSources ?? []),
            ...createSpecDialogSources(r.resolve(SpecsServiceToken), r.resolve(EventBusToken)),
            ["chat", createChatItemSource(r.resolve(ProjectsToken), r.resolve(EventBusToken))],
            [
              "request",
              createRequestItemSource(r.resolve(RequestViewsToken), r.resolve(EventBusToken)),
            ],
            ...createTimelineSources(r.resolve(TimelinesToken), r.resolve(TimelineStampsToken)),
          ]),
      ),
    );
  const services = bindReviewViews(bindRequestDialog(bindFixLoop(registry, a)));
  const scope = bindEffects(
    bindTimelines(
      bindChat(
        bindOrchestrator(
          bindShipping(
            bindReviews(
              bindUnits(
                bindNotifications(
                  bindShapings(
                    bindRequests(
                      bindScouts(
                        bindSessionStart(
                          bindShapingSessions(
                            bindSessions(bindSettings(services, a), a, inputsDeps),
                            a,
                          ),
                        ),
                      ),
                      a,
                    ),
                    a,
                    changesDepsOf,
                  ),
                  a,
                ),
                a,
              ),
              late,
            ),
            a,
            late,
          ),
          a,
          changesDepsOf,
          inputsDeps,
        ),
        a,
      ),
      a,
    ),
    a,
    changesDepsOf,
  ).build();
  late.attach(scope);
  return scope;
}

/**
 * Retries every effect left `failed` by an earlier run (the forge may have been unreachable),
 * then starts the effects dispatcher; an app-start step.
 */
export async function startEffects(scope: Resolver): Promise<void> {
  const dispatcher = scope.resolve(EffectDispatcherToken);
  for (const { id } of await listFailedEffects(scope.resolve(StoreToken))) {
    await dispatcher.retryFailed(id);
  }
  await dispatcher.start();
}
