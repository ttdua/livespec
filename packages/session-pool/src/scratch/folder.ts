import { constants, lstat, mkdir, open } from "node:fs/promises";
import { errorCode } from "../error-name.ts";

export const OWNER_ONLY = 0o700;

/** A refusal whose message is safe to show: it names a step and never a path. */
export class ScratchRefused extends Error {
  override readonly name = "ScratchRefused";
}

export const statIfAny = (path: string) =>
  lstat(path).catch((error: unknown) => {
    if (errorCode(error) === "ENOENT") return undefined;
    throw error;
  });

/** A folder itself, not a link to one. */
export const isRealFolder = async (path: string) => (await statIfAny(path))?.isDirectory() === true;

const OPEN_FOLDER_ITSELF = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_DIRECTORY;

/**
 * Sets the mode of the folder at `path` through a handle on that folder. Rejects, changing
 * nothing, when `path` is a link or not a folder, or cannot be opened for reading.
 */
export async function chmodFolderItself(path: string, mode: number): Promise<void> {
  const handle = await open(path, OPEN_FOLDER_ITSELF);
  try {
    await handle.chmod(mode);
  } finally {
    await handle.close();
  }
}

export async function ensureRealFolder(path: string): Promise<void> {
  await mkdir(path).catch((error: unknown) => {
    if (errorCode(error) !== "EEXIST") throw error;
  });
  if (!(await isRealFolder(path))) throw new ScratchRefused("a scratch folder is not a folder");
}
