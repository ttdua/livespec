import { join } from "node:path";
import type { SessionId } from "@livespec/contracts";
import { isRealFolder, ScratchRefused } from "./folder.ts";
import { installationId } from "./paths.ts";
import type { Locate } from "./real-location.ts";

export const SCRATCH_DIR = ".livespec";

export const ROOT_MOVED = "a projects root now leads elsewhere; restart livespec";
const DATA_DIR_MOVED = "the data directory now leads elsewhere; restart livespec";

/** Where scratch folders may lie, resolved at the time of the call. */
export type Area = {
  /** The roots that are there and have not moved. */
  readonly roots: readonly string[];
  readonly locked: readonly string[];
  readonly installation: string;
  /** A root was left out because it moved. */
  readonly rootMoved: boolean;
};

/** Throws `ScratchRefused` when the data directory moved, and when it is not there. */
export async function resolveArea(
  d: { roots(): Promise<readonly string[]>; dataDir: string },
  locate: Locate,
): Promise<Area> {
  const configured = await d.roots();
  const [data, ...found] = await Promise.all([d.dataDir, ...configured].map(locate));
  if (data?.moved === true) throw new ScratchRefused(DATA_DIR_MOVED);
  if (data?.real === undefined) throw new ScratchRefused("the data directory is missing");
  const there = found.flatMap((r) => (r.moved || r.real === undefined ? [] : [r.real]));
  const roots = [...new Set(there)];
  return {
    roots,
    locked: [...new Set([...roots, data.real])],
    installation: installationId(data.real),
    rootMoved: found.some((r) => r.moved),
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
