import type { DialogKind } from "#lib/features/dialogs/index.ts";
import type { DialogItemSources } from "#lib/features/dialogs/server/item-source.ts";
import type { UsageReports } from "@livespec/usage";
import type { AttentionSource } from "#lib/features/shell/server/attention.ts";

/** Development dialog kinds; client-safe, chosen at build time through `#dev-extensions`. */
export interface DevExtensions {
  readonly dialogKinds: readonly DialogKind[];
}

/** Development adapters for the dev composer; server-only, chosen through `#dev-adapters`. */
export interface DevAdapters {
  adapters(): {
    dialogItemSources?: DialogItemSources;
    attention?: AttentionSource;
    decorateUsageReports?: (reports: UsageReports) => UsageReports;
  };
}
