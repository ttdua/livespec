import type { Clock, Logger, Tracer } from "@livespec/contracts";
import type { SkillCodec, SourceFetcher } from "@livespec/skills";
import type { HolderSource, PackRepository, ProjectLookup } from "./ports.ts";

export type PacksServiceDeps = {
  readonly repo: PackRepository;
  readonly fetcher: SourceFetcher;
  readonly codec: SkillCodec;
  readonly projects: ProjectLookup;
  readonly holderSources: readonly HolderSource[];
  readonly clock: Clock;
  readonly logger: Logger;
  readonly tracer: Tracer;
};
