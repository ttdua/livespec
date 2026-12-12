import { chmod, lstat, readdir } from "node:fs/promises";
import { join } from "node:path";
import { isRecord } from "@livespec/contracts";

/** Recursive `chmod u+w`, so a read-only materialised tree can be removed. Missing paths are ignored. */
export async function makeWritable(dir: string): Promise<void> {
  const info = await lstat(dir).catch(() => null);
  if (!info || info.isSymbolicLink()) return;
  await chmod(dir, info.mode | 0o200);
  if (!info.isDirectory()) return;
  for (const entry of await readdir(dir)) await makeWritable(join(dir, entry));
}

/** The `code` of a Node fs error (`ENOENT`, `EEXIST`, ...); undefined for any other thrown value. */
export function errnoCode(error: unknown): string | undefined {
  return isRecord(error) && typeof error.code === "string" ? error.code : undefined;
}
