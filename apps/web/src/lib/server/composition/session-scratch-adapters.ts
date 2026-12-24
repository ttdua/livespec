import { dirname, sep } from "node:path";
import { domainError, err, type Async, type Logger } from "@livespec/contracts";
import type { AppSettingsService, ProjectService } from "@livespec/projects";
import { createBuildFolders, type BuildFolders, type RefusedFolder } from "@livespec/repo-git";
import { toolchainCaches } from "@livespec/session-pool";
import {
  createSessionScratch,
  openableCaches,
  type ScratchPlace,
  type SessionScratch,
  type SessionScratchDeps,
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

const notOpened = (refused: readonly RefusedFolder[]): readonly string[] =>
  refused.length === 0
    ? []
    : [
        `writable folders not opened: ${refused.map((r) => `${r.folder} (${r.reason})`).join(", ")}`,
      ];

/**
 * What a session that builds may write: the build folders of its checkout, those of the project
 * setting included, and the toolchain caches below `home`. Rejects when the project cannot be read.
 */
export function openFoldersOf(deps: {
  readonly projects: Pick<ProjectService, "get">;
  readonly home: string;
  readonly buildFolders: BuildFolders;
}): SessionScratchDeps["openFolders"] {
  const platform = process.platform === "darwin" ? "darwin" : "linux";
  return async ({ cwd, projectId }, lockedPaths) => {
    const project = await deps.projects.get(projectId);
    if (!project.ok) throw new Error(project.error.code);
    const [built, caches] = await Promise.all([
      deps.buildFolders.open(cwd, project.value.settings.value.writableFolders),
      openableCaches(toolchainCaches(platform), deps.home, lockedPaths),
    ]);
    if (!built.folders.every((folder) => folder.startsWith(`${cwd}${sep}`))) {
      throw new Error("a build folder lies outside its checkout");
    }
    return {
      paths: [...built.folders, ...caches.write],
      files: caches.writeFiles,
      warnings: notOpened(built.refused),
    };
  };
}

/** The scratch folders of read-only sessions under the projects roots, keyed by `dataDir`. */
export function sessionScratchOf(
  dataDir: string | undefined,
  deps: {
    readonly settings: Pick<AppSettingsService, "get">;
    readonly projects: Pick<ProjectService, "get" | "list">;
    readonly home: string;
    readonly logger: Logger;
  },
): SessionScratch {
  if (dataDir === undefined) return noSessionScratch();
  return createSessionScratch({
    roots: projectsRootsOf(deps.settings, deps.projects),
    dataDir,
    openFolders: openFoldersOf({
      projects: deps.projects,
      home: deps.home,
      buildFolders: createBuildFolders(),
    }),
    logger: deps.logger,
  });
}
