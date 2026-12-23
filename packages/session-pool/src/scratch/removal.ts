import { randomUUID } from "node:crypto";
import { chmod, rename } from "node:fs/promises";
import { join } from "node:path";
import type { SessionId } from "@livespec/contracts";
import { errorCode } from "../error-name.ts";
import { OWNER_ONLY, statIfAny } from "./folder.ts";
import { removeTree } from "./remove-tree.ts";

/** Marks a folder whose removal has begun; no session uses it again. */
export const REMOVING_PREFIX = ".removing-";

const ignoreMissing = (error: unknown) => {
  if (errorCode(error) !== "ENOENT") throw error;
};

/**
 * Renames the session's folder inside the locked installation folder, then deletes it. The new
 * name is outside what the session's sandbox may write. A missing folder is already removed.
 */
export async function removeSessionFolder(home: string, id: SessionId): Promise<void> {
  const folder = join(home, id);
  const stats = await statIfAny(folder);
  if (stats === undefined) return;
  // macOS does not rename a folder its owner cannot write. The locked parent keeps this one
  // from being swapped for a link.
  if (stats.isDirectory()) {
    await chmod(folder, stats.mode | OWNER_ONLY).catch(ignoreMissing);
  }
  const aside = join(home, `${REMOVING_PREFIX}${id}-${randomUUID()}`);
  const renamed = await rename(folder, aside).then(
    () => true,
    (error: unknown) => {
      ignoreMissing(error);
      return false;
    },
  );
  if (renamed) await removeTree(aside);
}
