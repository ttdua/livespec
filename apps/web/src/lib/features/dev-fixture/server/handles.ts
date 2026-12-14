import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DialogItemSources } from "#lib/features/dialogs/server/item-source.ts";
import type { AttentionSource } from "#lib/features/shell/server/attention.ts";
import type { UiAdapters } from "#lib/server/composition/compose.ts";
import type { HolderSource } from "@livespec/packs";
import type { UsageReports } from "@livespec/usage";
import { countingReports } from "./counting-reports.ts";
import { createFixtureAttention } from "./fixture-attention.ts";
import { createFixtureHolders, type FixtureHolders } from "./fixture-holders.ts";
import { createFixtureMcp, type FixtureMcp } from "./fixture-mcp.ts";
import { fixturePaths, type FixturePaths } from "./fixture-paths.ts";
import { createFixtureSource, type FixtureSource } from "./fixture-source.ts";
import { createFixtureSpecInit, type FixtureSpecInit } from "./fixture-spec-init.ts";
import type { SeedLedger } from "./settings-seed.ts";
import { settingsCounters, type SettingsCounter } from "./settings-counters.ts";

type Attention = ReturnType<typeof createFixtureAttention>;
type Counter = ReturnType<typeof countingReports>;
type Handles = {
  source: FixtureSource;
  attention: Attention;
  counter: { current?: Counter };
  holders: FixtureHolders;
  mcp: FixtureMcp;
  specInit: FixtureSpecInit;
  settingsCounter: SettingsCounter;
  settingsLedger: SeedLedger;
  /** Set by `devFixtureAdapters`, which the dev composer calls before any fixture command runs. */
  paths?: FixturePaths;
};

declare global {
  // `var` is the only way to type a globalThis property.
  var __livespecDevFixture: Handles | undefined;
}

/** The fixture handles; kept on `globalThis` so the dev composer and the remotes share them across HMR. */
export function fixtureHandles(): Handles {
  globalThis.__livespecDevFixture ??= {
    source: createFixtureSource(),
    attention: createFixtureAttention(),
    counter: {},
    holders: createFixtureHolders(),
    mcp: createFixtureMcp(),
    specInit: createFixtureSpecInit(),
    settingsCounter: settingsCounters(),
    settingsLedger: { agent: false, dsn: false },
  };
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

/** `ui` adapters for the dev composer: the fixture source and attention, the usage and settings counters, and the settings fixtures. */
export function devFixtureAdapters(
  env: Readonly<Record<string, string | undefined>>,
): UiAdapters & {
  dialogItemSources: DialogItemSources;
  attention: AttentionSource;
  decorateUsageReports: (reports: UsageReports) => UsageReports;
  holderSources: readonly HolderSource[];
} {
  const handles = fixtureHandles();
  const { source, attention, counter, holders, mcp, specInit, settingsCounter } = handles;
  handles.paths = foldersOf(env);
  return {
    dialogItemSources: new Map([["fixture", source]]),
    attention: attention.source,
    decorateUsageReports: (reports) => {
      counter.current = countingReports(reports);
      return counter.current;
    },
    holderSources: [holders.source],
    mcpLibrary: { secrets: mcp.secrets, probe: mcp.probe },
    specInit: specInit.port,
    decorateSettingsServices: settingsCounter.decorators,
    skillFolderRoots: [handles.paths.skillsRoot],
  };
}
