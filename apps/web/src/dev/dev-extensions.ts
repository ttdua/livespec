import type { DialogKind } from "#lib/features/dialogs/index.ts";
import type { UiAdapters } from "#lib/server/composition/compose.ts";
import type { HolderSource } from "@livespec/packs";

/** Development dialog kinds; client-safe, chosen at build time through `#dev-extensions`. */
export interface DevExtensions {
  readonly dialogKinds: readonly DialogKind[];
}

/** Development adapters for the dev composer; server-only, chosen through `#dev-adapters`. */
export interface DevAdapters {
  adapters(): UiAdapters & {
    /** Work that holds a project's workflow pack; goes to `composeApp`'s `holderSources`. */
    holderSources?: readonly HolderSource[];
  };
}
