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
 * Adds the owner's full access to `folder`, which macOS needs to rename it; does nothing when
 * `folder` is not a real folder, and a failed `chmod` is not reported.
 * `folder` must lie in a locked parent, so that no link can be swapped in under the `chmod`.
 */
async function tryAllowRename(folder: string): Promise<void> {
  const stats = await statIfAny(folder);
  if (stats?.isDirectory() !== true) return;
  await chmod(folder, stats.mode | OWNER_ONLY).catch(() => {});
}

/**
 * Removes the session's folder from the locked installation folder `home`: renames it to a
 * `REMOVING_PREFIX` name, off the path the session's sandbox may write, then deletes it. A
 * missing folder is fine.
 */
export async function removeSessionFolder(home: string, id: SessionId): Promise<void> {
  const folder = join(home, id);
  await tryAllowRename(folder);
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
