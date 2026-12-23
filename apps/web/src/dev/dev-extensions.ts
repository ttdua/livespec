import type { Clock, GitPort } from "@livespec/contracts";
import type { AppConfig } from "@livespec/config";
import type {
  ForgeAdapters,
  GiteaForgeFactory,
  GithubForgeFactory,
  KnownTokens,
} from "@livespec/forge";
import type { ModelRegistry } from "@livespec/model-pools";
import type { OrchestratorModelGuard, ProjectService } from "@livespec/projects";
import type { ItemSource } from "@livespec/references/server";
import type { AppDatabase } from "#lib/server/composition/tokens.ts";
import type { EnvironmentProbe } from "#lib/features/environment/server/probe.ts";
import type { DialogKind } from "#lib/features/dialogs/index.ts";
import type { UiAdapters } from "#lib/server/composition/compose.ts";
import type { HolderSource } from "@livespec/packs";

/** Development dialog kinds; client-safe, chosen at build time through `#dev-extensions`. */
export interface DevExtensions {
  readonly dialogKinds: readonly DialogKind[];
}

/** Development adapters for the dev composer; server-only, chosen through `#dev-adapters`. */
export interface DevAdapters {
  /** `env` is the process environment as the config loader read it. */
  adapters(env: Readonly<Record<string, string | undefined>>): UiAdapters & {
    /** Work that holds a project: blocks its delete and pack switch; goes to `composeApp`'s `holderSources`. Read inside transactions: must not query the store. */
    holderSources?: readonly HolderSource[];
    /** Extra reference index sources; go to `composeApp`'s `referenceSources`. */
    referenceSources?: readonly ItemSource<AppDatabase>[];
    /** The remaining members are `composeApp` overrides; they are present only with `LIVESPEC_DEV_FIXTURE=1`. */
    forge?: (config: AppConfig, knownTokens: KnownTokens) => ForgeAdapters;
    forgeFactories?: { github: GithubForgeFactory; gitea: GiteaForgeFactory };
    git?: GitPort;
    /** Seed clock for `composeApp`; absent → the system clock. */
    clock?: Clock;
    environment?: EnvironmentProbe;
    modelRegistry?: ModelRegistry;
    orchestratorModelGuard?: OrchestratorModelGuard;
    wrapProjects?: (s: ProjectService) => ProjectService;
  };
}
