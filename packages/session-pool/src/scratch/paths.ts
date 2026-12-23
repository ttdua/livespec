import { createHash } from "node:crypto";
import { realpath } from "node:fs/promises";
import { errorCode } from "../error-name.ts";
import { isWithin } from "../sandbox/confinement.ts";

const INSTALLATION_ID_LENGTH = 8;

/** Only these mean "not there"; any other failure must not silently leave a path unlocked. */
const MISSING_CODES: readonly unknown[] = ["ENOENT", "ENOTDIR"];

const realPathIfAny = (path: string) =>
  realpath(path).catch((error: unknown) => {
    if (MISSING_CODES.includes(errorCode(error))) return undefined;
    throw error;
  });

/** The real location of each path that exists, in the given order, each once. */
export async function realPaths(paths: readonly string[]): Promise<readonly string[]> {
  const resolved = await Promise.all(paths.map(realPathIfAny));
  return [...new Set(resolved.filter((path) => path !== undefined))];
}

/** What a read-only session may not change: every projects root and the data directory. */
export const lockedPaths = (roots: readonly string[], dataDir: string) =>
  realPaths([...roots, dataDir]);

/** The deepest of the roots that holds the checkout. All paths must be real. */
export function rootOf(checkout: string, realRoots: readonly string[]): string | undefined {
  return realRoots
    .filter((root) => isWithin(checkout, root))
    .toSorted((a, b) => b.length - a.length)[0];
}

/** Tells the folders of daemons with different data directories apart. */
export function installationId(realDataDir: string): string {
  return createHash("sha256").update(realDataDir).digest("hex").slice(0, INSTALLATION_ID_LENGTH);
}
