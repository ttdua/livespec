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
  /** `env` is the process environment as the config loader read it. */
  adapters(env: Readonly<Record<string, string | undefined>>): {
    dialogItemSources?: DialogItemSources;
    attention?: AttentionSource;
    decorateUsageReports?: (reports: UsageReports) => UsageReports;
    /** The remaining members are `composeApp` overrides; they are present only with `LIVESPEC_DEV_FIXTURE=1`. */
    forge?: (config: AppConfig, knownTokens: KnownTokens) => ForgeAdapters;
    forgeFactories?: { github: GithubForgeFactory; gitea: GiteaForgeFactory };
    git?: GitPort;
    environment?: EnvironmentProbe;
    modelRegistry?: ModelRegistry;
    wrapProjects?: (s: ProjectService) => ProjectService;
  };
}
