import { lstat } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { SessionConfinement } from "@livespec/contracts";
import { realPathIfAny, unlessMissing } from "../missing-path.ts";

/** `path` with a leading `~/` replaced by the home folder. */
export const expandHome = (path: string, home: string): string =>
  path.startsWith("~/") ? join(home, path.slice(2)) : path;

const lstatIfAny = (path: string) => lstat(path).catch(unlessMissing);

async function ownFileOf(path: string): Promise<string | undefined> {
  const found = await lstatIfAny(path);
  return found?.isFile() === true ? realPathIfAny(path) : undefined;
}

/**
 * The names a confined process needs to read `path`: as written, which may lead through links, and
 * real. None when it does not exist. Rejects when it cannot be checked.
 */
async function namesOf(path: string): Promise<readonly string[]> {
  const real = await realPathIfAny(path);
  if (real === undefined) return [];
  const written = resolve(path);
  return written !== real && (await realPathIfAny(written)) === real ? [written, real] : [real];
}

/**
 * Like `existingPaths`, for reading only: a path that leads through a link is answered both as
 * written and as its real path. Rejects when a path cannot be checked.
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

/**
 * The real paths of the ones that exist, each once; `~/` stands for `home`. Rejects when a path
 * cannot be checked.
 */
export const existingPaths = (paths: readonly string[], home: string): Promise<readonly string[]> =>
  kept(paths, home, realPathIfAny);

/** Like `existingPaths`, for files to be written: links and all but regular files are dropped. */
export const existingOwnFiles = (
  paths: readonly string[],
  home: string,
): Promise<readonly string[]> => kept(paths, home, ownFileOf);

/** Whether `path`, a real path when it was chosen, still is that folder or that file of its own. */
async function isStill(path: string, kind: "isFile" | "isDirectory"): Promise<boolean> {
  const found = await lstatIfAny(path);
  if (found?.[kind]() !== true) return false;
  return (await realPathIfAny(path))?.normalize() === path.normalize();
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
 * their real paths were chosen. Rejects when one of them cannot be checked.
 */
export async function withoutReplaced(c: SessionConfinement): Promise<SessionConfinement> {
  const [writablePaths, writableFiles] = await Promise.all([
    stillThere(c.writablePaths, "isDirectory"),
    stillThere(c.writableFiles, "isFile"),
  ]);
  return { ...c, writablePaths, writableFiles };
}
