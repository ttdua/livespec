import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ChangeId, Clock, GitPort } from "@livespec/contracts";
import type { AppConfig } from "@livespec/config";
import type {
  ForgeAdapters,
  GiteaForgeFactory,
  GithubForgeFactory,
  KnownTokens,
} from "@livespec/forge";
import type { ModelRegistry } from "@livespec/model-pools";
import type { ProjectService } from "@livespec/projects";
import type { EnvironmentProbe } from "#lib/features/environment/server/probe.ts";
import type { DialogItemSources } from "#lib/features/dialogs/server/item-source.ts";
import type { UiAdapters } from "#lib/server/composition/compose.ts";
import type { HolderSource } from "@livespec/packs";
import type { UsageReports } from "@livespec/usage";
import { systemIdGenerator } from "@livespec/contracts/system";
import { passThroughSandbox, recordingScratch } from "@livespec/session-pool/fakes";
import { appScope } from "#lib/server/composition/app-scope.ts";
import { gateStatusOf } from "#lib/server/composition/requests-adapters.ts";
import {
  EventBusToken,
  RequestsToken,
  SessionPoolToken,
  UnitsToken,
} from "#lib/server/composition/tokens.ts";
import { countingBoard, type CountingBoard } from "./board-counter.ts";
import { chatCounters, type ChatCounter } from "./chat-counters.ts";
import {
  anyPlanExcept,
  createFixtureGates,
  noGateConditions,
  noUnitIssues,
  type FixtureGates,
} from "./fixture-gates.ts";
import { createFixtureAgent, type FixtureAgent } from "./fixture-agent.ts";
import { createFixtureSessions, type FixtureSessions } from "./fixture-sessions.ts";
import { createFixtureSignals, type FixtureSignals } from "./fixture-signals.ts";
import { countingReports } from "./counting-reports.ts";
import { createEnvironmentFixture, type EnvironmentFixture } from "./environment-fixture.ts";
import { createFixtureClock, type FixtureClock } from "./fixture-clock.ts";
import { createFixtureAttention } from "./fixture-attention.ts";
import { createFixtureCounters, type FixtureCounters } from "./fixture-counters.ts";
import { createFixtureWaiting, type FixtureWaiting } from "./fixture-waiting.ts";
import { createFixtureLiveSource } from "./fixture-live-source.ts";
import { createFixtureHolders, type FixtureHolders } from "./fixture-holders.ts";
import { createFixtureMcp, type FixtureMcp } from "./fixture-mcp.ts";
import { fixturePaths, type FixturePaths } from "./fixture-paths.ts";
import { createFixtureSource, type FixtureSource } from "./fixture-source.ts";
import type { ItemSource } from "@livespec/references/server";
import type { AppDatabase } from "#lib/server/composition/tokens.ts";
import { fixtureEffectContribution } from "./fixture-effects.ts";
import { fixtureReferenceSource } from "./fixture-reference-source.ts";
import { fixtureRelatedSource } from "./fixture-related-source.ts";
import { createFixtureSpecInit, type FixtureSpecInit } from "./fixture-spec-init.ts";
import { createForgeFixture, type ForgeFixture } from "./forge-fixture.ts";
import { createGitFixture, type GitFixture } from "./git-fixture.ts";
import { createModelsFixture, type ModelsFixture } from "./models-fixture.ts";
import { createFixtureCatalog, type FixtureCatalog } from "./fixture-catalog.ts";
import { createFixtureProbe, type FixtureProbe } from "./fixture-probe.ts";
import type { SeedLedger } from "./settings-seed.ts";
import { settingsCounters, type SettingsCounter } from "./settings-counters.ts";
import { timelineCounter, type TimelineCounter } from "./timeline-counter.ts";

type Attention = ReturnType<typeof createFixtureAttention>;
type Counter = ReturnType<typeof countingReports>;
export type Handles = {
  source: FixtureSource;
  attention: Attention;
  /** Waiting requests the journeys seed; the attention count reads them. */
  waiting: FixtureWaiting;
  counters: FixtureCounters;
  /** The usage reports call counter (`decorateUsageReports`); always on, like the dialog fixtures. */
  counter: { current?: Counter };
  forge: ForgeFixture;
  git: GitFixture;
  environment: EnvironmentFixture;
  models: ModelsFixture;
  /** Answers the runtime checks of the dev server. */
  probe: FixtureProbe;
  /** Answers the discovery of custom providers. */
  catalog: FixtureCatalog;
  /** Whether the last `devFixtureAdapters` call found the flag on; the seed commands need it. */
  active: boolean;
  holders: FixtureHolders;
  mcp: FixtureMcp;
  specInit: FixtureSpecInit;
  settingsCounter: SettingsCounter;
  settingsLedger: SeedLedger;
  /** Seed clock: the wall clock plus an offset only the seeds move; never reset backwards. */
  clock: FixtureClock;
  /** Board fixtures: settable signals, gate approvals and the board call counter. */
  signals: FixtureSignals;
  gates: FixtureGates;
  /** Seeded changes whose plan approval is checked for real. */
  plans: Set<ChangeId>;
  board: { current?: CountingBoard };
  /** Chat read counters (`decorateChatService`, `decorateReferenceSearch`). */
  chat: ChatCounter;
  /** The scripted agent every pool session of the dev server runs on. */
  agent: FixtureAgent;
  /** Main sessions: of the pool for a seeded timeline project, fake ids otherwise. */
  sessions: FixtureSessions;
  /** Timeline service call counter (`decorateTimelineService`). */
  timeline: TimelineCounter;
  /** Set by `devFixtureAdapters`, which the dev composer calls before any fixture command runs. */
  paths?: FixturePaths;
};

declare global {
  // `var` is the only way to type a globalThis property.
  var __livespecDevFixture: Handles | undefined;
}

/** The environment variable that switches the fixture adapters on; read from the config's `env`. */
const FIXTURE_FLAG = "LIVESPEC_DEV_FIXTURE";

export const fixturesOn = (env: Readonly<Record<string, string | undefined>>): boolean =>
  env[FIXTURE_FLAG] === "1";

function createHandles(): Handles {
  const counters = createFixtureCounters();
  const waiting = createFixtureWaiting();
  return {
    source: createFixtureSource(),
    attention: createFixtureAttention(),
    waiting,
    counters,
    counter: {},
    forge: createForgeFixture(counters),
    git: createGitFixture(),
    environment: createEnvironmentFixture(),
    models: createModelsFixture(),
    probe: createFixtureProbe(),
    catalog: createFixtureCatalog(),
    active: false,
    holders: createFixtureHolders(),
    mcp: createFixtureMcp(),
    specInit: createFixtureSpecInit(),
    settingsCounter: settingsCounters(),
    settingsLedger: { agent: false },
    signals: createFixtureSignals(
      async () => (await appScope()).resolve(EventBusToken),
      systemIdGenerator,
    ),
    gates: createFixtureGates(async () => {
      const scope = await appScope();
      return gateStatusOf(scope.resolve(RequestsToken), () => scope.resolve(UnitsToken));
    }),
    plans: new Set(),
    clock: createFixtureClock(),
    board: {},
    chat: chatCounters(),
    agent: createFixtureAgent(),
    sessions: createFixtureSessions(async () => (await appScope()).resolve(SessionPoolToken)),
    timeline: timelineCounter(),
  };
}

/** The fixture handles; kept on `globalThis` so the dev composer and the remotes share them across HMR. */
export function fixtureHandles(): Handles {
  globalThis.__livespecDevFixture ??= createHandles();
  return globalThis.__livespecDevFixture;
}

/**
 * The fixture folders: under `LIVESPEC_DATA_DIR`, which the journey and e2e scripts always set;
 * a bare dev server falls back to a fixed tmp folder.
 */
function foldersOf(env: Readonly<Record<string, string | undefined>>): FixturePaths {
  const dataDir = env.LIVESPEC_DATA_DIR;
  return fixturePaths(
    dataDir === undefined || dataDir === "" ? join(tmpdir(), "livespec-dev-fixture") : dataDir,
  );
}

/** The fixture folders chosen when the dev adapters were built. */
export function fixtureFolders(): FixturePaths {
  const { paths } = fixtureHandles();
  if (paths === undefined) throw new Error("the dev fixture adapters are not composed");
  return paths;
}

/**
 * What the dev composer takes from the fixture: `UiAdapters` go to `composeApp`'s `ui`, the other
 * keys are `composeApp` overrides.
 */
export type FixtureAdapters = UiAdapters & {
  dialogItemSources: DialogItemSources;
  decorateUsageReports: (reports: UsageReports) => UsageReports;
  holderSources?: readonly HolderSource[];
  referenceSources?: readonly ItemSource<AppDatabase>[];
  forge?: (config: AppConfig, knownTokens: KnownTokens) => ForgeAdapters;
  forgeFactories?: { github: GithubForgeFactory; gitea: GiteaForgeFactory };
  git?: GitPort;
  clock?: Clock;
  environment?: EnvironmentProbe;
  modelRegistry?: ModelRegistry;
  wrapProjects?: (s: ProjectService) => ProjectService;
};

/**
 * `ui` adapters for the dev composer: the fixture source and the usage call counter always (they
 * predate the flag); the waiting requests, attention, forge, git, environment, model, pool
 * and settings fakes only with `LIVESPEC_DEV_FIXTURE=1`, so a plain `bun run dev` keeps the real adapters
 * (requests-backed waiting counts).
 */
export function devFixtureAdapters(
  env: Readonly<Record<string, string | undefined>>,
): FixtureAdapters {
  const handles = fixtureHandles();
  const { source, attention, counter, counters, forge, git, environment, models } = handles;
  const { holders, mcp, specInit, settingsCounter } = handles;
  handles.active = fixturesOn(env);
  handles.paths = foldersOf(env);
  const ui = {
    dialogItemSources: new Map([
      ["fixture", source],
      ["fixture-related", fixtureRelatedSource],
      ["fixture-live", createFixtureLiveSource(source)],
    ]),
    decorateUsageReports: (reports: UsageReports) => {
      counter.current = countingReports(reports);
      return counter.current;
    },
  };
  if (!handles.active) return ui;
  return {
    ...ui,
    decorateAttention: attention.decorate,
    decorateWaitingRequests: handles.waiting.decorate,
    forge: () => forge.adapters,
    forgeFactories: forge.factories,
    git: git.git,
    clock: handles.clock,
    environment: environment.probe,
    modelRegistry: models.registry,
    agentProbe: handles.probe.probe,
    providerCatalog: handles.catalog.catalog,
    wrapProjects: (service) => counters.wrapProjects(service),
    holderSources: [holders.source],
    referenceSources: [fixtureReferenceSource<AppDatabase>()],
    mainSessions: handles.sessions,
    agentSessions: handles.agent,
    agentSandbox: passThroughSandbox(),
    sessionScratch: recordingScratch(),
    decorateTimelineService: handles.timeline.decorateTimelineService,
    statusSignals: [handles.signals.changes],
    shapingSignals: handles.signals.shapings,
    gateStatus: handles.gates,
    gateConditions: noGateConditions,
    decoratePlanApprovals: anyPlanExcept(handles.plans),
    unitsExitCheck: noUnitIssues,
    reviewsExitCheck: noUnitIssues,
    decorateBoardService: (service) => {
      handles.board.current = countingBoard(service);
      return handles.board.current;
    },
    decorateChatService: handles.chat.decorateChatService,
    decorateChatVersions: handles.chat.decorateChatVersions,
    decorateReferenceSearch: handles.chat.decorateReferenceSearch,
    mcpLibrary: { secrets: mcp.secrets, probe: mcp.probe },
    specInit: specInit.port,
    decorateSettingsServices: settingsCounter.decorators,
    effectHandlers: [fixtureEffectContribution],
    skillFolderRoots: [handles.paths.skillsRoot],
  };
}
