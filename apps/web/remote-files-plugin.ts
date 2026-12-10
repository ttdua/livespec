import { readdirSync } from "node:fs";
import { resolve } from "node:path";
import type { Plugin } from "vite";

/** Id of the virtual module: `export default { "<hash>": "<file>" }`. */
export const REMOTE_FILES_MODULE = "virtual:livespec/remote-files";
const RESOLVED = `\0${REMOTE_FILES_MODULE}`;

/** Copy of SvelteKit's `utils/hash.js` (djb2, base 36) for strings; a repository test pins it to Kit's. */
export function kitHash(value: string): string {
  let hash = 5381;
  let i = value.length;
  while (i) hash = (hash * 33) ^ value.charCodeAt(--i);
  return (hash >>> 0).toString(36);
}

/** Maps Kit's remote id (hash of the root-relative posix path) to that path; a collision is an error. */
export function remoteFileMap(
  files: readonly string[],
  hashOf: (file: string) => string = kitHash,
): Record<string, string> {
  const map: Record<string, string> = {};
  for (const file of files) {
    const hash = hashOf(file);
    const other = map[hash];
    if (other !== undefined) {
      throw new Error(`remote files ${other} and ${file} share the hash ${hash}`);
    }
    map[hash] = file;
  }
  return map;
}

/** Root-relative posix paths of every `src/**\/*.remote.ts`, sorted. */
export function listRemoteFiles(root: string): string[] {
  const files = readdirSync(resolve(root, "src"), { recursive: true, encoding: "utf8" });
  return files
    .map((file) => file.replaceAll("\\", "/"))
    .filter((file) => file.endsWith(".remote.ts"))
    .map((file) => `src/${file}`)
    .sort();
}

/** Serves the remote id map to server code so the web handle can name remote calls. */
export function remoteFiles(): Plugin {
  let root = "";
  return {
    name: "livespec:remote-files",
    configResolved: (config) => {
      root = config.root;
    },
    resolveId: (id) => (id === REMOTE_FILES_MODULE ? RESOLVED : undefined),
    load(id) {
      if (id !== RESOLVED) return undefined;
      return `export default ${JSON.stringify(remoteFileMap(listRemoteFiles(root)))};`;
    },
  };
}
