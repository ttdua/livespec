import { join } from "node:path";
import type { SandboxAccess } from "../domain/sandbox-access.ts";
import { isWithin, reachesLockedPath } from "./confinement.ts";
import { existingOwnFiles, existingPaths, readablePaths } from "./existing-paths.ts";
import { KEYCHAIN_FOLDER } from "./profile.ts";
import { SandboxRefusal } from "./refusal.ts";
import { isTooWide, sharedFolders } from "./width.ts";

type Kind = "state folder" | "state file" | "keychain folder" | "readable folder";

type Limits = {
  readonly home: string;
  readonly lockedPaths: readonly string[];
  readonly shared: readonly string[];
};

function requireNarrow(kind: Kind, paths: readonly string[], l: Limits): void {
  if (paths.some((path) => isTooWide(path, l.home, l.shared))) {
    throw new SandboxRefusal(
      `the agent's ${kind} is, or holds, the home folder or ~/.local; point its link to a folder of its own`,
    );
  }
}

const MOVE_OUT = "move it out of the projects root and the data directory";

/** For what is written: neither may lie in the other. */
function requireApart(kind: Kind, paths: readonly string[], l: Limits): void {
  const overlaps = (path: string) =>
    reachesLockedPath(path, l.lockedPaths) ||
    l.lockedPaths.some((locked) => isWithin(path, locked));
  if (paths.some(overlaps)) {
    throw new SandboxRefusal(
      `the agent's ${kind} lies in a locked folder or holds one; ${MOVE_OUT}`,
    );
  }
}

/** For what is only read: a locked folder is readable, one around it must not be opened. */
function requireNotAround(kind: Kind, paths: readonly string[], l: Limits): void {
  if (paths.some((path) => reachesLockedPath(path, l.lockedPaths))) {
    throw new SandboxRefusal(`the agent's ${kind} holds a locked folder; ${MOVE_OUT}`);
  }
}

/**
 * The parts of `access` that exist on this host. What is written is named by its real path only; a
 * written folder reached through a link is also read under its link name. `home` must be real.
 * Rejects with a `SandboxRefusal` when a part is too wide or would open a locked path.
 */
export async function agentAccess(
  access: SandboxAccess,
  home: string,
  lockedPaths: readonly string[],
): Promise<SandboxAccess> {
  const [write, writeNames, writeFiles, read, [keychain], shared] = await Promise.all([
    existingPaths(access.write, home),
    readablePaths(access.write, home),
    existingOwnFiles(access.writeFiles, home),
    readablePaths(access.read, home),
    existingPaths([`~/${KEYCHAIN_FOLDER}`], home),
    sharedFolders(home, [".local"]),
  ]);
  const limits = { home, lockedPaths, shared };
  const hasKeychain = access.keychain && keychain === join(home, KEYCHAIN_FOLDER);
  requireNarrow("state folder", writeNames, limits);
  requireNarrow("state file", writeFiles, limits);
  requireNarrow("readable folder", read, limits);
  requireApart("state folder", writeNames, limits);
  requireApart("state file", writeFiles, limits);
  if (hasKeychain) requireApart("keychain folder", [keychain], limits);
  requireNotAround("readable folder", read, limits);
  const linkNames = writeNames.filter((path) => !write.includes(path));
  return {
    write,
    writeFiles,
    read: [...new Set([...read, ...linkNames])],
    keychain: hasKeychain,
  };
}
