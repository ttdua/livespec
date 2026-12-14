import type { DialogItemSources } from "#lib/features/dialogs/server/item-source.ts";
import type { AttentionSource } from "#lib/features/shell/server/attention.ts";
import type { UsageReports } from "@livespec/usage";
import { countingReports } from "./counting-reports.ts";
import { createFixtureAttention } from "./fixture-attention.ts";
import { createFixtureSource, type FixtureSource } from "./fixture-source.ts";

type Attention = ReturnType<typeof createFixtureAttention>;
type Counter = ReturnType<typeof countingReports>;
type Handles = { source: FixtureSource; attention: Attention; counter: { current?: Counter } };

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
  };
  return globalThis.__livespecDevFixture;
}

/** `ui` adapters for the dev composer: the fixture source and attention, and the usage call counter. */
export function devFixtureAdapters(): {
  dialogItemSources: DialogItemSources;
  attention: AttentionSource;
  decorateUsageReports: (reports: UsageReports) => UsageReports;
} {
  const { source, attention, counter } = fixtureHandles();
  return {
    dialogItemSources: new Map([["fixture", source]]),
    attention: attention.source,
    decorateUsageReports: (reports) => {
      counter.current = countingReports(reports);
      return counter.current;
    },
  };
}
