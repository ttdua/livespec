import { lstat, realpath } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { SessionConfinement } from "@livespec/contracts";

/** `path` with a leading `~/` replaced by the home folder. */
export const expandHome = (path: string, home: string): string =>
  path.startsWith("~/") ? join(home, path.slice(2)) : path;

async function realPathOf(path: string): Promise<string | undefined> {
  return realpath(path).catch(() => undefined);
}

async function ownFileOf(path: string): Promise<string | undefined> {
  const found = await lstat(path).catch(() => undefined);
  return found?.isFile() === true ? realPathOf(path) : undefined;
}

/**
 * The names a confined process needs to read `path`: as written, which may lead through links, and
 * real. None when it does not exist.
 */
async function namesOf(path: string): Promise<readonly string[]> {
  const real = await realPathOf(path);
  if (real === undefined) return [];
  const written = resolve(path);
  return written !== real && (await realPathOf(written)) === real ? [written, real] : [real];
}

/**
 * Like `existingPaths`, for reading only: a path that leads through a link is answered both as
 * written and as its real path.
 */
export async function readablePaths(
  paths: readonly string[],
  home: string,
): Promise<readonly string[]> {
  const found = await Promise.all(paths.map((path) => namesOf(expandHome(path, home))));
  return [...new Set(found.flat())];
}

async function kept(
  paths: readonly string[],
  home: string,
  realOf: (path: string) => Promise<string | undefined>,
): Promise<readonly string[]> {
  const found = await Promise.all(paths.map((path) => realOf(expandHome(path, home))));
  return [...new Set(found.filter((path) => path !== undefined))];
}

/** The real paths of the ones that exist, each once; `~/` stands for `home`. */
export const existingPaths = (paths: readonly string[], home: string): Promise<readonly string[]> =>
  kept(paths, home, realPathOf);

/** Like `existingPaths`, for files to be written: links and all but regular files are dropped. */
export const existingOwnFiles = (
  paths: readonly string[],
  home: string,
): Promise<readonly string[]> => kept(paths, home, ownFileOf);

/** Whether `path`, a real path when it was chosen, still is that folder or that file of its own. */
async function isStill(path: string, kind: "isFile" | "isDirectory"): Promise<boolean> {
  const found = await lstat(path).catch(() => undefined);
  if (found?.[kind]() !== true) return false;
  return (await realPathOf(path))?.normalize() === path.normalize();
}

async function stillThere(
  paths: readonly string[],
  kind: "isFile" | "isDirectory",
): Promise<readonly string[]> {
  const found = await Promise.all(paths.map((path) => isStill(path, kind)));
  return paths.filter((_path, index) => found[index] === true);
}

/**
 * The confinement without the writable folders and files that are gone or have been replaced since
 * their real paths were chosen.
 */
export async function withoutReplaced(c: SessionConfinement): Promise<SessionConfinement> {
  const [writablePaths, writableFiles] = await Promise.all([
    stillThere(c.writablePaths, "isDirectory"),
    stillThere(c.writableFiles, "isFile"),
  ]);
  return { ...c, writablePaths, writableFiles };
}
