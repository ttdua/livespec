import { createHash } from "node:crypto";
import { realPathIfAny } from "../missing-path.ts";
import { isWithin } from "../sandbox/confinement.ts";

const INSTALLATION_ID_LENGTH = 8;

/** The real location of each path that exists, in the given order, each once. */
export async function realPaths(paths: readonly string[]): Promise<readonly string[]> {
  const resolved = await Promise.all(paths.map(realPathIfAny));
  return [...new Set(resolved.filter((path) => path !== undefined))];
}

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
