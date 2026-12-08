import type { DialogItemSources } from "#lib/features/dialogs/server/item-source.ts";
import type { AttentionSource } from "#lib/features/shell/server/attention.ts";
import { createFixtureAttention } from "./fixture-attention.ts";
import { createFixtureSource, type FixtureSource } from "./fixture-source.ts";

type Attention = ReturnType<typeof createFixtureAttention>;
type Handles = { source: FixtureSource; attention: Attention };

const KEY = Symbol.for("livespec.dev-fixture");
const holder = globalThis as { [KEY]?: Handles };

/** The fixture handles; kept on `globalThis` so the dev composer and the remotes share them across HMR. */
export function fixtureHandles(): Handles {
  holder[KEY] ??= { source: createFixtureSource(), attention: createFixtureAttention() };
  return holder[KEY];
}

/** `ui` adapters for the dev composer: the fixture source and attention. */
export function devFixtureAdapters(): {
  dialogItemSources: DialogItemSources;
  attention: AttentionSource;
} {
  const { source, attention } = fixtureHandles();
  return { dialogItemSources: new Map([["fixture", source]]), attention: attention.source };
}
