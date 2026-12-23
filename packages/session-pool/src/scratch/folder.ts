import { lstat, mkdir } from "node:fs/promises";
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

export async function ensureRealFolder(path: string): Promise<void> {
  await mkdir(path).catch((error: unknown) => {
    if (errorCode(error) !== "EEXIST") throw error;
  });
  if (!(await isRealFolder(path))) throw new ScratchRefused("a scratch folder is not a folder");
}
