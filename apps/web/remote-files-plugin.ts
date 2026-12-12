import { readdirSync } from "node:fs";
import { relative, resolve } from "node:path";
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
    .toSorted();
}

/**
 * Root-relative posix paths of the `.remote.ts` files among bundled module ids, sorted. Only these
 * get a Kit endpoint; files the build left out (the dev fixture) must not reach the binary.
 */
export function bundledRemoteFiles(root: string, moduleIds: Iterable<string>): string[] {
  const files = new Set<string>();
  for (const id of moduleIds) {
    const path = id.split("?")[0] ?? "";
    if (!path.endsWith(".remote.ts") || path.includes("node_modules")) continue;
    files.add(relative(root, path).replaceAll("\\", "/"));
  }
  return [...files].toSorted();
}

/** Stand-in for the map in a build until the module graph is known. */
const PLACEHOLDER = "__livespec_remote_files__";
const PLACEHOLDER_LITERAL = new RegExp(`(["'\`])${PLACEHOLDER}\\1`);

/**
 * Serves the remote id map to server code so the web handle can name remote calls. The dev server
 * maps every remote file; a build maps only the remote files in the bundle, filled in once the
 * module graph is complete.
 */
export function remoteFiles(): Plugin {
  let root = "";
  let command: "build" | "serve" = "build";
  return {
    name: "livespec:remote-files",
    configResolved: (config) => {
      root = config.root;
      command = config.command;
    },
    resolveId: (id) => (id === REMOTE_FILES_MODULE ? RESOLVED : undefined),
    load(id) {
      if (id !== RESOLVED) return undefined;
      const map = command === "serve" ? remoteFileMap(listRemoteFiles(root)) : PLACEHOLDER;
      return `export default ${JSON.stringify(map)};`;
    },
    renderChunk(code) {
      if (!PLACEHOLDER_LITERAL.test(code)) return null;
      const map = remoteFileMap(bundledRemoteFiles(root, this.getModuleIds()));
      return { code: code.replace(PLACEHOLDER_LITERAL, () => JSON.stringify(map)), map: null };
    },
  };
}
