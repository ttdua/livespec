import { chmod, lstat, readdir } from "node:fs/promises";
import { join } from "node:path";
import { isRecord } from "@livespec/contracts";

/** A rejection handler that answers `fallback` for a missing path and rethrows any other error. */
export const whenMissing =
  <T>(fallback: T) =>
  (error: unknown): T => {
    if (isMissing(error)) return fallback;
    throw error;
  };

/** Recursive `chmod u+w`, so a read-only materialised tree can be removed. Missing paths are ignored; any other failure rejects. */
export async function makeWritable(dir: string): Promise<void> {
  const info = await lstat(dir).catch(whenMissing(null));
  if (!info || info.isSymbolicLink()) return;
  await chmod(dir, info.mode | 0o200);
  if (!info.isDirectory()) return;
  for (const entry of await readdir(dir)) await makeWritable(join(dir, entry));
}

/** Whether `error` says that the path does not exist (`ENOENT` or `ENOTDIR`). */
export function isMissing(error: unknown): boolean {
  const code = errnoCode(error);
  return code === "ENOENT" || code === "ENOTDIR";
}

/** The `code` of a Node fs error (`ENOENT`, `EEXIST`, ...); undefined for any other thrown value. */
export function errnoCode(error: unknown): string | undefined {
  return isRecord(error) && typeof error.code === "string" ? error.code : undefined;
}
