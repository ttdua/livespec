import { isNotFound } from "./not-found.ts";
import { dirname } from "node:path";
import { chmod, open, readFile, rename, rm } from "node:fs/promises";
import type { ConfigFileValues, ConfigPatch } from "./app-config.ts";
import { ConfigError } from "./errors.ts";
import { patchConfigText, readConfigText } from "./file-text.ts";

export interface ConfigFileStore {
  read(): Promise<ConfigFileValues>;
  write(patch: ConfigPatch): Promise<void>;
}

/** The fs seam of the store; a test double can fail any step. */
export type AtomicFs = {
  readText(path: string): Promise<string | undefined>;
  writeTemp(path: string, text: string, mode: number): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  remove(path: string): Promise<void>;
  /** Flushes a directory entry so a completed rename survives a crash. */
  syncDir?(dir: string): Promise<void>;
};

export const nodeAtomicFs: AtomicFs = {
  async readText(path) {
    try {
      return await readFile(path, "utf8");
    } catch (error) {
      if (isNotFound(error)) return undefined;
      throw error;
    }
  },
  async writeTemp(path, text, mode) {
    const handle = await open(path, "wx", mode);
    try {
      await handle.writeFile(text);
      await handle.sync();
    } finally {
      await handle.close();
    }
    await chmod(path, mode);
  },
  rename,
  async syncDir(dir) {
    const handle = await open(dir, "r");
    try {
      await handle.sync();
    } finally {
      await handle.close();
    }
  },
  remove: (path) => rm(path, { force: true }),
};

export function createConfigFileStore(path: string, fs: AtomicFs = nodeAtomicFs): ConfigFileStore {
  return {
    async read() {
      const result = readConfigText((await fs.readText(path)) ?? "");
      if (!result.ok) throw new ConfigError(result.error);
      return result.value;
    },
    // Concurrent writes are last-writer-wins: the settings page is the only writer.
    async write(patchValues) {
      const patched = patchConfigText((await fs.readText(path)) ?? "", patchValues);
      if (!patched.ok) throw new ConfigError(patched.error);
      const tmp = `${path}.${crypto.randomUUID()}.tmp`;
      try {
        await fs.writeTemp(tmp, patched.value, 0o600);
        await fs.rename(tmp, path);
      } catch (error) {
        await fs.remove(tmp).catch(() => undefined);
        throw error;
      }
      // The rename already happened; any directory fsync failure (sync or async) is ignored.
      try {
        await fs.syncDir?.(dirname(path));
      } catch {
        // ignored on purpose
      }
    },
  };
}
