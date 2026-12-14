import type { GitPort } from "@livespec/contracts";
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
import type { AttentionSource } from "#lib/features/shell/server/attention.ts";
import type { UsageReports } from "@livespec/usage";
import { countingReports } from "./counting-reports.ts";
import { createEnvironmentFixture, type EnvironmentFixture } from "./environment-fixture.ts";
import { createFixtureAttention } from "./fixture-attention.ts";
import { createFixtureCounters, type FixtureCounters } from "./fixture-counters.ts";
import { createFixtureSource, type FixtureSource } from "./fixture-source.ts";
import { createForgeFixture, type ForgeFixture } from "./forge-fixture.ts";
import { createGitFixture, type GitFixture } from "./git-fixture.ts";
import { createModelsFixture, type ModelsFixture } from "./models-fixture.ts";

type Attention = ReturnType<typeof createFixtureAttention>;
type Counter = ReturnType<typeof countingReports>;
export type Handles = {
  source: FixtureSource;
  attention: Attention;
  counters: FixtureCounters;
  /** The usage reports call counter (`decorateUsageReports`); always on, like the dialog fixtures. */
  counter: { current?: Counter };
  forge: ForgeFixture;
  git: GitFixture;
  environment: EnvironmentFixture;
  models: ModelsFixture;
  /** Whether the last `devFixtureAdapters` call found the flag on; the seed commands need it. */
  active: boolean;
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
  return {
    source: createFixtureSource(),
    attention: createFixtureAttention(),
    counters,
    counter: {},
    forge: createForgeFixture(counters),
    git: createGitFixture(),
    environment: createEnvironmentFixture(),
    models: createModelsFixture(),
    active: false,
  };
}

/** The fixture handles; kept on `globalThis` so the dev composer and the remotes share them across HMR. */
export function fixtureHandles(): Handles {
  globalThis.__livespecDevFixture ??= createHandles();
  return globalThis.__livespecDevFixture;
}

/** What the dev composer takes from the fixture; the keys after `decorateUsageReports` are `composeApp` overrides. */
export type FixtureAdapters = {
  dialogItemSources: DialogItemSources;
  attention: AttentionSource;
  decorateUsageReports: (reports: UsageReports) => UsageReports;
  forge?: (config: AppConfig, knownTokens: KnownTokens) => ForgeAdapters;
  forgeFactories?: { github: GithubForgeFactory; gitea: GiteaForgeFactory };
  git?: GitPort;
  environment?: EnvironmentProbe;
  modelRegistry?: ModelRegistry;
  wrapProjects?: (s: ProjectService) => ProjectService;
};

/**
 * `ui` adapters for the dev composer: the fixture source, attention and the usage call counter
 * always (they predate the flag), the forge, git, environment and model fakes only with
 * `LIVESPEC_DEV_FIXTURE=1`, so a plain `bun run dev` keeps the real adapters.
 */
export function devFixtureAdapters(
  env: Readonly<Record<string, string | undefined>>,
): FixtureAdapters {
  const handles = fixtureHandles();
  const { source, attention, counter, counters, forge, git, environment, models } = handles;
  handles.active = fixturesOn(env);
  const ui = {
    dialogItemSources: new Map([["fixture", source]]),
    attention: attention.source,
    decorateUsageReports: (reports: UsageReports) => {
      counter.current = countingReports(reports);
      return counter.current;
    },
  };
  if (!handles.active) return ui;
  return {
    ...ui,
    forge: () => forge.adapters,
    forgeFactories: forge.factories,
    git: git.git,
    environment: environment.probe,
    modelRegistry: models.registry,
    wrapProjects: (service) => counters.wrapProjects(service),
  };
}
