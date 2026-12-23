import { realpath } from "node:fs/promises";
import { join } from "node:path";
import type { SessionId } from "@livespec/contracts";
import { isRealFolder } from "./folder.ts";
import { installationId, lockedPaths, realPaths } from "./paths.ts";

export const SCRATCH_DIR = ".livespec";

/** Where scratch folders may lie, resolved at the time of the call. */
export type Area = {
  readonly roots: readonly string[];
  readonly locked: readonly string[];
  readonly installation: string;
};

export async function resolveArea(d: {
  roots(): Promise<readonly string[]>;
  dataDir: string;
}): Promise<Area> {
  const configured = await d.roots();
  return {
    roots: await realPaths(configured),
    locked: await lockedPaths(configured, d.dataDir),
    installation: installationId(await realpath(d.dataDir)),
  };
}

export const homeUnder = (root: string, area: Area) => join(root, SCRATCH_DIR, area.installation);

/** The installation folder under `root`, when it and `.livespec` are real folders. */
export async function existingHome(root: string, area: Area): Promise<string | undefined> {
  const home = homeUnder(root, area);
  const real = (await isRealFolder(join(root, SCRATCH_DIR))) && (await isRealFolder(home));
  return real ? home : undefined;
}

/** The session's folder, under whichever root it was made. */
export async function findFolder(id: SessionId, area: Area): Promise<string | undefined> {
  for (const root of area.roots) {
    const home = await existingHome(root, area);
    if (home !== undefined && (await isRealFolder(join(home, id)))) return join(home, id);
  }
  return undefined;
}
