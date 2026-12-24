import { dirname, join, sep } from "node:path";
import { domainError, err, type Async, type Logger } from "@livespec/contracts";
import type { AppSettingsService, ProjectService } from "@livespec/projects";
import { createBuildFolders, type BuildFolders, type RefusedFolder } from "@livespec/repo-git";
import { toolchainCaches } from "@livespec/session-pool";
import {
  createSessionScratch,
  isWithin,
  openableCaches,
  overlapsLockedPath,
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

type NotOpened = { readonly folder: string; readonly reason: RefusedFolder["reason"] | "locked" };

const printable = (folder: string) => folder.replaceAll(/\p{Cc}/gu, "?");

const notOpened = (folders: readonly NotOpened[]): readonly string[] => {
  if (folders.length === 0) return [];
  const named = folders.map((f) => `${printable(f.folder)} (${f.reason})`);
  return [`writable folders not opened: ${named.join(", ")}`];
};

/**
 * The build folders without those that equal, hold or lie in one of `closed`, and what is not
 * opened: the `setting` folders in setting order, then the found folders that were refused.
 */
function apartFrom(
  closed: readonly string[],
  built: Awaited<ReturnType<BuildFolders["open"]>>,
  checkout: string,
  setting: readonly string[],
): { readonly folders: readonly string[]; readonly refused: readonly NotOpened[] } {
  const left = built.folders.filter((folder) => overlapsLockedPath(folder, closed));
  const refusedSetting = setting.flatMap((folder): readonly NotOpened[] => {
    const known = built.refused.find((r) => r.folder === folder);
    if (known !== undefined) return [known];
    const path = join(checkout, folder);
    const isLeft = left.some((outer) => isWithin(path, outer));
    return isLeft || overlapsLockedPath(path, closed) ? [{ folder, reason: "locked" }] : [];
  });
  const refusedFound = built.refused.filter((r) => !setting.includes(r.folder));
  return {
    folders: built.folders.filter((folder) => !left.includes(folder)),
    refused: [...refusedSetting, ...refusedFound],
  };
}

/**
 * What a session that builds may write: the build folders of its checkout, those of the project
 * setting included, and the toolchain caches below `home`. A build folder that reaches a locked
 * path other than the roots holding the checkout is left out. Rejects when the project cannot be
 * read, with its error code as `code`.
 */
export function openFoldersOf(deps: {
  readonly projects: Pick<ProjectService, "get">;
  readonly home: string;
  readonly buildFolders: BuildFolders;
}): SessionScratchDeps["openFolders"] {
  const platform = process.platform === "darwin" ? "darwin" : "linux";
  return async ({ cwd, projectId }, lockedPaths, checkoutRoots) => {
    const project = await deps.projects.get(projectId);
    if (!project.ok) {
      throw Object.assign(new Error("the project cannot be read"), { code: project.error.code });
    }
    const setting = project.value.settings.value.writableFolders;
    const [built, caches] = await Promise.all([
      deps.buildFolders.open(cwd, setting),
      openableCaches(toolchainCaches(platform), deps.home, lockedPaths),
    ]);
    if (!built.folders.every((folder) => folder.startsWith(`${cwd}${sep}`))) {
      throw new Error("a build folder lies outside its checkout");
    }
    const closed = lockedPaths.filter((path) => !checkoutRoots.includes(path));
    const apart = apartFrom(closed, built, cwd, setting);
    return {
      paths: [...apart.folders, ...caches.write],
      files: caches.writeFiles,
      warnings: notOpened(apart.refused),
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
