import { join } from "node:path";
import type { AgentProbe, ProviderModelCatalog } from "@livespec/model-pools/server";
import { bunEnvironmentProbe } from "#lib/features/environment/server/bun-probe.ts";
import type { EnvironmentProbe } from "#lib/features/environment/server/probe.ts";
import { dialogsMigrations } from "#lib/features/dialogs/server/drafts.store.ts";
import type { DialogItemSources } from "#lib/features/dialogs/server/item-source.ts";
import {
  runCommand,
  type CommandRunner,
} from "#lib/features/notifications/server/command-runner.ts";
import { desktopNotifierFor } from "#lib/features/notifications/server/desktop-notifier.ts";
import type { WaitingRequests } from "#lib/features/notifications/server/ports.ts";
import type { NotificationAdapters } from "./wire-notifications.ts";
import { openBrowser, spawnDetached } from "../daemon/browser.ts";
import type { AttentionSource } from "#lib/features/shell/server/attention.ts";
import {
  changesMigrations,
  type GateStatus,
  type MainSessions,
  type PhaseExitCheck,
  type StatusSignalSource,
} from "@livespec/changes";
import type { AppConfig, ProcessInput } from "@livespec/config";
import {
  createEventBus,
  systemClock,
  systemIdGenerator,
  noopTracer,
} from "@livespec/contracts/system";
import { decidersMigrations } from "@livespec/decider-system-one/server";
import type { Scope } from "@livespec/di";
import { docsMigrations } from "@livespec/durable-docs";
import {
  createGhCli,
  createGiteaProbe,
  createGithubScopes,
  createKnownTokens,
  createTeaLogins,
  forgeMigrations,
  type ForgeAdapters,
  type GiteaForgeFactory,
  type GithubForgeFactory,
  type KnownTokens,
} from "@livespec/forge";
import type { Clock, GitPort } from "@livespec/contracts";
import type { ModelRegistry } from "@livespec/model-pools";
import { forgeItemsMigrations } from "@livespec/forge-items";
import { inputsMigrations } from "@livespec/inputs";
import { createFileLogger, type FileLogger } from "@livespec/logging";
import { mcpMigrations } from "@livespec/mcp/server";
import { orchestratorMigrations } from "@livespec/orchestrator/server";
import { poolsMigrations } from "@livespec/model-pools/server";
import {
  projectsMigrations,
  type OrchestratorModelGuard,
  type ProjectService,
} from "@livespec/projects";
import { referencesMigrations } from "@livespec/references/server";
import { BunVerify, fsDependencyLinker, GitCli, verifyMigrations } from "@livespec/repo-git";
import { usageMigrations, type UsageReports } from "@livespec/usage";
import type { Keychain } from "@livespec/mcp-library";
import { bunKeychain, envThenKeychain, mcpLibraryMigrations } from "@livespec/mcp-library/server";
import { installBundledPacks, packsMigrations, type HolderSource } from "@livespec/packs";
import type { McpProbe, SecretSource } from "@livespec/mcp-library";
import type { SpecInit } from "#lib/features/settings/server/spec-init.ts";
import { requestsMigrations } from "@livespec/requests";
import { sessionsMigrations } from "@livespec/session-pool";
import { shapingsMigrations, type ShapingSignals } from "@livespec/shapings";
import { skillsMigrations } from "@livespec/skills/server";
import { unitsMigrations } from "@livespec/units";
import { reviewsMigrations } from "@livespec/reviews";
import { scoutsMigrations } from "@livespec/scouts";
import { fixLoopMigrations } from "@livespec/fix-loop";
import { shippingMigrations } from "@livespec/shipping";
import { migrateToLatest, openStore, storeMigrations } from "@livespec/store";
import {
  createForwardingLogger,
  piAcpEnv,
  startDaemonTelemetry,
  telemetrySettings,
  type DaemonTelemetry,
  type SentryBunModule,
} from "@livespec/telemetry";
import { ensureDataDir } from "../daemon/data-dir.ts";
import { processOutput } from "../daemon/output.ts";
import {
  AppSettingsToken,
  DeciderStoreToken,
  PacksToken,
  OutboxRetentionToken,
  RetentionSweepToken,
  ShapingsToken,
  VerifyRunnerToken,
  type AppDatabase,
  type Store,
} from "./tokens.ts";
import type { BoardService } from "#lib/features/board/server/board.service.ts";
import type { ChatService } from "#lib/features/chat/server/chat.service.ts";
import type { ChatVersionCounters } from "#lib/features/chat/server/chat-version.ts";
import type { TimelineService } from "#lib/features/timelines/server/timeline.service.ts";
import type { AcpAgentSessions, AgentSandbox } from "@livespec/session-pool/acp";
import type { SessionScratch } from "@livespec/session-pool/server";
import type { ItemSource, ReferenceSearch } from "@livespec/references/server";
import { closeAfterFailure } from "./close-after-failure.ts";
import { lazyConfigSettings } from "./lazy-config-settings.ts";
import type { EffectHandlerContribution } from "./wire-effects.ts";
import { startEffects, wireApp } from "./wire.ts";
import { startTuning } from "./wire-deciders.ts";
import { startNotifications } from "./wire-notifications.ts";
import { startRequests } from "./wire-requests.ts";
import type { SettingsDecorators } from "./wire-settings.ts";
import { startSessions } from "./wire-sessions.ts";
import { startShapingSessions } from "./wire-shaping-sessions.ts";
import { startShipping } from "./wire-shipping.ts";
import { startUnits } from "./wire-units.ts";
import { startReviews } from "./wire-reviews.ts";
import { bindScoutEvents, startScouts } from "./wire-scouts.ts";
import { bindFixLoopEvents, startFixLoop } from "./wire-fix-loop.ts";
import { startOrchestrator } from "./wire-orchestrator.ts";
import { startChat } from "./wire-chat.ts";
import { startForgeItems } from "./wire-forge-items.ts";
import { startTimelines } from "./wire-timelines.ts";

/** Adapters the dev server adds on top of the real ones; absent (and absent in the binary) → none. */
export type UiAdapters = {
  dialogItemSources?: DialogItemSources;
  attention?: AttentionSource;
  /** Effect handlers after those of the modules. */
  effectHandlers?: readonly EffectHandlerContribution[];
  waitingRequests?: WaitingRequests;
  decorateWaitingRequests?: NotificationAdapters["decorateWaitingRequests"];
  decorateAttention?: NotificationAdapters["decorateAttention"];
  decorateUsageReports?: (reports: UsageReports) => UsageReports;
  decorateBoardService?: (service: BoardService) => BoardService;
  decorateChatService?: (service: ChatService) => ChatService;
  decorateChatVersions?: (counters: ChatVersionCounters) => ChatVersionCounters;
  decorateReferenceSearch?: (search: ReferenceSearch) => ReferenceSearch;
  decorateTimelineService?: (service: TimelineService) => TimelineService;
  /** Agent sessions of the pool; absent → the ACP adapter spawning the pool's agent commands. */
  agentSessions?: AcpAgentSessions;
  /** Locks read-only sessions in; absent → the sandbox of the operating system. */
  agentSandbox?: AgentSandbox;
  /** Writable folders of read-only sessions; absent → folders under the projects root. */
  sessionScratch?: SessionScratch;
  /** Opens the main session of a change; absent → the session pool's main sessions. */
  mainSessions?: MainSessions;
  /** Status signal sources after the requests service's `open-request`; absent → none. */
  statusSignals?: readonly StatusSignalSource[];
  /** Shapings with a pending question or request; absent → none. */
  shapingSignals?: ShapingSignals;
  /** Gate approvals and escalations; absent → the requests service's gates. */
  gateStatus?: GateStatus;
  /** Replaces the units exit check; absent → the units service's check. */
  unitsExitCheck?: PhaseExitCheck;
  /** Replaces the reviews exit check; absent → the reviews service's check. */
  reviewsExitCheck?: PhaseExitCheck;
  /** Replaces the MCP secret source and/or probe. */
  mcpLibrary?: { secrets?: SecretSource; probe?: McpProbe };
  /** Extra folders skill folder sources may read from, besides home. */
  skillFolderRoots?: readonly string[];
  specInit?: SpecInit;
  decorateSettingsServices?: SettingsDecorators;
  /** Answers the runtime checks; absent → the ACP probe. */
  agentProbe?: AgentProbe;
  /** Lists the models of custom providers; absent → the HTTP discovery. */
  providerCatalog?: ProviderModelCatalog;
};

/** Identity of merge commits the app creates itself; agents commit with their own. */
const APP_GIT_IDENTITY = {
  GIT_AUTHOR_NAME: "livespec",
  GIT_AUTHOR_EMAIL: "livespec@localhost",
  GIT_COMMITTER_NAME: "livespec",
  GIT_COMMITTER_EMAIL: "livespec@localhost",
};

/** Secrets redacted from verify output: every known forge token plus the telemetry DSN. */
export function knownSecretsOf(knownTokens: KnownTokens, config: AppConfig): readonly string[] {
  return [
    ...knownTokens.list(),
    ...(config.telemetry.dsn === undefined || config.telemetry.dsn === ""
      ? []
      : [config.telemetry.dsn]),
  ];
}

/**
 * Creates the data directory, opens the real adapters from `config`, wires them and ensures app
 * settings for `home`. On failure it closes what was opened, reports each failed clean-up step
 * through `err` and rejects with the original error. Telemetry starts only when `telemetry.dsn`
 * is set; otherwise no Sentry module is loaded, and a failing SDK start degrades to no telemetry.
 */
export async function composeApp(
  config: AppConfig,
  deps: {
    home: string;
    /** The input given to `loadAppConfig`; the settings service reads the same layers. */
    input: ProcessInput;
    /** Process environment; the first source of MCP server variables. */
    env: Readonly<Record<string, string | undefined>>;
    /** Fallback source of MCP server variables; absent → the user keychain. */
    keychain?: Keychain;
    err?: (m: string) => void;
    forge?: (config: AppConfig, knownTokens: KnownTokens) => ForgeAdapters;
    /** Absent → the real GitHub and Gitea forge factories. */
    forgeFactories?: { github: GithubForgeFactory; gitea: GiteaForgeFactory };
    /** Absent → `GitCli`. */
    git?: GitPort;
    /** Absent → `systemClock`. */
    clock?: Clock;
    /** Absent → the Bun `git --version` probe. */
    environment?: EnvironmentProbe;
    /** Absent → pi's model catalog. */
    modelRegistry?: ModelRegistry;
    /** Absent → a guard over the orchestrator pool. */
    orchestratorModelGuard?: OrchestratorModelGuard;
    /** Applied where the project service is bound; absent → unchanged. */
    wrapProjects?: (s: ProjectService) => ProjectService;
    loadSentry?: () => Promise<SentryBunModule>;
    /** Work that holds a project: blocks its delete and pack switch; absent → none. Read inside transactions: must not query the store. */
    holderSources?: readonly HolderSource[];
    /** Extra reference index sources (dev fixtures); absent → none. */
    referenceSources?: readonly ItemSource<AppDatabase>[];
    /** Runs the desktop notifier commands; absent → `runCommand`. */
    runCommand?: CommandRunner;
    ui?: UiAdapters;
  },
): Promise<Scope> {
  const err = deps.err ?? processOutput.err;
  const settings = telemetrySettings(config);
  let telemetry: DaemonTelemetry | undefined;
  let store: Store | undefined;
  try {
    if (settings !== undefined) {
      try {
        telemetry = await startDaemonTelemetry(
          settings,
          deps.loadSentry === undefined ? {} : { load: deps.loadSentry },
        );
      } catch (error) {
        err(
          `livespec: telemetry disabled: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
    await ensureDataDir(config.dataDir);
    store = openStore<AppDatabase>(config.storage.databasePath, {
      busyTimeoutMs: config.storage.busyTimeoutMs,
    });
    await migrateToLatest(store, [
      storeMigrations,
      forgeMigrations,
      projectsMigrations,
      inputsMigrations,
      referencesMigrations,
      forgeItemsMigrations,
      docsMigrations,
      poolsMigrations,
      decidersMigrations,
      usageMigrations,
      mcpMigrations,
      skillsMigrations,
      packsMigrations,
      mcpLibraryMigrations,
      dialogsMigrations,
      verifyMigrations,
      changesMigrations,
      sessionsMigrations,
      shapingsMigrations,
      requestsMigrations,
      unitsMigrations,
      reviewsMigrations,
      scoutsMigrations,
      fixLoopMigrations,
      orchestratorMigrations,
      shippingMigrations,
    ]);
    const knownTokens = createKnownTokens();
    const forge = deps.forge?.(config, knownTokens) ?? {
      gh: createGhCli({ knownTokens }),
      tea: createTeaLogins(config.forge.teaConfigPaths),
      githubScopes: createGithubScopes(),
      giteaProbe: createGiteaProbe(),
      knownTokens,
    };
    const file = openFileLogger(config, err);
    const logger =
      telemetry === undefined
        ? file
        : createForwardingLogger(file, telemetry.api, {
            logs: config.telemetry.logs,
            level: config.log.level,
          });
    const scope = wireApp({
      store,
      clock: deps.clock ?? systemClock,
      ids: systemIdGenerator,
      bus: createEventBus(),
      logger,
      tracer: noopTracer,
      forge,
      git: deps.git ?? new GitCli({ env: APP_GIT_IDENTITY, logger }),
      environment: deps.environment ?? bunEnvironmentProbe,
      verify: new BunVerify({ logger }),
      linker: fsDependencyLinker,
      knownSecrets: () => knownSecretsOf(forge.knownTokens, config),
      mcpLibrary: {
        secrets:
          deps.ui?.mcpLibrary?.secrets ??
          envThenKeychain({ env: deps.env, keychain: deps.keychain ?? bunKeychain, logger }),
        ...(deps.ui?.mcpLibrary?.probe === undefined ? {} : { probe: deps.ui.mcpLibrary.probe }),
      },
      env: deps.env,
      configSettings: lazyConfigSettings(deps.input, config.dataDir),
      dataDir: config.dataDir,
      orchestratorDbPath: join(config.dataDir, "orchestrator.db"),
      orchestratorCredentialsPath: join(config.dataDir, "orchestrator-credentials.json"),
      agentTelemetryEnv: piAcpEnv(settings),
      skills: {
        root: join(config.dataDir, "skills"),
        home: deps.home,
        ...(deps.ui?.skillFolderRoots === undefined
          ? {}
          : { folderRoots: deps.ui.skillFolderRoots }),
      },
      ...(deps.forgeFactories === undefined ? {} : { forgeFactories: deps.forgeFactories }),
      ...(deps.modelRegistry === undefined ? {} : { modelRegistry: deps.modelRegistry }),
      ...(deps.orchestratorModelGuard === undefined
        ? {}
        : { orchestratorModelGuard: deps.orchestratorModelGuard }),
      ...(deps.wrapProjects === undefined ? {} : { wrapProjects: deps.wrapProjects }),
      ...(telemetry === undefined ? {} : { telemetry }),
      ...(deps.holderSources === undefined ? {} : { holderSources: deps.holderSources }),
      ...(deps.referenceSources === undefined ? {} : { referenceSources: deps.referenceSources }),
      ...(deps.ui?.dialogItemSources === undefined
        ? {}
        : { dialogItemSources: deps.ui.dialogItemSources }),
      desktopNotifier: desktopNotifierFor({
        enabled: config.notifications.desktop,
        platform: deps.input.platform,
        deps: {
          run: deps.runCommand ?? runCommand,
          open: (url) =>
            openBrowser(url, {
              command: config.server.browser,
              spawn: spawnDetached,
              log: (m) => logger.warn(m),
            }),
          logger,
        },
      }),
      ...(deps.ui?.waitingRequests === undefined
        ? {}
        : { waitingRequests: deps.ui.waitingRequests }),
      ...(deps.ui?.attention === undefined ? {} : { attention: deps.ui.attention }),
      ...(deps.ui?.decorateWaitingRequests === undefined
        ? {}
        : { decorateWaitingRequests: deps.ui.decorateWaitingRequests }),
      ...(deps.ui?.decorateAttention === undefined
        ? {}
        : { decorateAttention: deps.ui.decorateAttention }),
      ...(deps.ui?.effectHandlers === undefined ? {} : { effectHandlers: deps.ui.effectHandlers }),
      ...(deps.ui?.specInit === undefined ? {} : { specInit: deps.ui.specInit }),
      ...(deps.ui?.agentProbe === undefined ? {} : { agentProbe: deps.ui.agentProbe }),
      ...(deps.ui?.providerCatalog === undefined
        ? {}
        : { providerCatalog: deps.ui.providerCatalog }),
      ...(deps.ui?.decorateSettingsServices === undefined
        ? {}
        : { decorateSettingsServices: deps.ui.decorateSettingsServices }),
      ...(deps.ui?.decorateUsageReports === undefined
        ? {}
        : { decorateUsageReports: deps.ui.decorateUsageReports }),
      ...(deps.ui?.mainSessions === undefined ? {} : { mainSessions: deps.ui.mainSessions }),
      ...(deps.ui?.statusSignals === undefined ? {} : { statusSignals: deps.ui.statusSignals }),
      ...(deps.ui?.shapingSignals === undefined ? {} : { shapingSignals: deps.ui.shapingSignals }),
      ...(deps.ui?.gateStatus === undefined ? {} : { gateStatus: deps.ui.gateStatus }),
      ...(deps.ui?.unitsExitCheck === undefined ? {} : { unitsExitCheck: deps.ui.unitsExitCheck }),
      ...(deps.ui?.reviewsExitCheck === undefined
        ? {}
        : { reviewsExitCheck: deps.ui.reviewsExitCheck }),
      ...(deps.ui?.decorateBoardService === undefined
        ? {}
        : { decorateBoardService: deps.ui.decorateBoardService }),
      ...(deps.ui?.decorateChatService === undefined
        ? {}
        : { decorateChatService: deps.ui.decorateChatService }),
      ...(deps.ui?.decorateChatVersions === undefined
        ? {}
        : { decorateChatVersions: deps.ui.decorateChatVersions }),
      ...(deps.ui?.decorateTimelineService === undefined
        ? {}
        : { decorateTimelineService: deps.ui.decorateTimelineService }),
      ...(deps.ui?.agentSessions === undefined ? {} : { agentSessions: deps.ui.agentSessions }),
      ...(deps.ui?.agentSandbox === undefined ? {} : { agentSandbox: deps.ui.agentSandbox }),
      ...(deps.ui?.sessionScratch === undefined ? {} : { sessionScratch: deps.ui.sessionScratch }),
      ...(deps.ui?.decorateReferenceSearch === undefined
        ? {}
        : { decorateReferenceSearch: deps.ui.decorateReferenceSearch }),
    });
    // The scope owns the store and telemetry now and closes them on dispose.
    store = undefined;
    telemetry = undefined;
    try {
      await scope.resolve(AppSettingsToken).ensure(deps.home);
      await installBundledPacks(scope.resolve(PacksToken));
      await scope.resolve(DeciderStoreToken).seed();
      scope.resolve(RetentionSweepToken).start();
      scope.resolve(OutboxRetentionToken).start();
      // Answers missed while stopped are recorded first, so their follow-up effects run at start.
      await startReviews(scope);
      await startUnits(scope);
      bindScoutEvents(scope);
      bindFixLoopEvents(scope);
      await startEffects(scope);
      await startScouts(scope);
      await scope.resolve(ShapingsToken).activateQueued();
      await scope.resolve(VerifyRunnerToken).recover();
      startChat(scope);
      startForgeItems(scope);
      startTimelines(scope);
      await startOrchestrator(scope);
      startSessions(scope);
      startFixLoop(scope);
      await startShapingSessions(scope);
      startRequests(scope);
      startShipping(scope);
      await startNotifications(scope);
      startTuning(scope);
    } catch (error) {
      await closeAfterFailure(err, [{ name: "app container", run: () => scope.dispose() }]);
      throw error;
    }
    return scope;
  } catch (error) {
    await closeAfterFailure(err, [
      { name: "telemetry", run: () => telemetry?.close() },
      { name: "store", run: () => store?.destroy() },
    ]);
    throw error;
  }
}

/** The local file logger; the first write failure is reported once through `err`. */
function openFileLogger(config: AppConfig, err: (m: string) => void): FileLogger {
  let reported = false;
  return createFileLogger({
    dir: join(config.dataDir, "logs"),
    level: config.log.level,
    clock: systemClock,
    onError: (error) => {
      if (reported) return;
      reported = true;
      err(`livespec: log write failed: ${error instanceof Error ? error.message : String(error)}`);
    },
  });
}
