import { dirname } from "node:path";
import { domainError, err, type Async, type Logger } from "@livespec/contracts";
import type { AppSettingsService, ProjectService } from "@livespec/projects";
import { createCheckoutCopier } from "@livespec/repo-git";
import {
  createSessionScratch,
  type ScratchPlace,
  type SessionScratch,
} from "@livespec/session-pool/server";

/** The configured projects root and the root each stored project was added under; may repeat. */
export function projectsRootsOf(
  settings: Pick<AppSettingsService, "get">,
  projects: Pick<ProjectService, "list">,
): () => Promise<readonly string[]> {
  return async () => {
    const [app, stored] = await Promise.all([settings.get(), projects.list()]);
    return [app.value.projectsRoot, ...stored.map((p) => dirname(dirname(p.clonePath)))];
  };
}

/** Scratch folders of an app without a data directory: none can be made, none is removed. */
function noSessionScratch(): SessionScratch {
  const refuse = async (): Async<ScratchPlace, "scratch-failed"> =>
    err(domainError("scratch-failed", "no data directory"));
  return {
    prepare: refuse,
    reopen: refuse,
    remove: async () => undefined,
    sweep: async () => undefined,
  };
}

/** The scratch folders of read-only sessions under the projects roots, keyed by `dataDir`. */
export function sessionScratchOf(
  dataDir: string | undefined,
  deps: {
    readonly settings: Pick<AppSettingsService, "get">;
    readonly projects: Pick<ProjectService, "list">;
    readonly logger: Logger;
  },
): SessionScratch {
  if (dataDir === undefined) return noSessionScratch();
  const copier = createCheckoutCopier();
  return createSessionScratch({
    roots: projectsRootsOf(deps.settings, deps.projects),
    dataDir,
    copyCheckout: (from, to) => copier.copy(from, to),
    logger: deps.logger,
  });
}
