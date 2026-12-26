import { chmod, mkdir, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Logger } from "@livespec/contracts";
import { errorCode } from "../error-name.ts";
import type { NonoProfile } from "./profile.ts";

export type ProfileFiles = {
  /**
   * The folder of the profile files, made when missing and answered as its real path. The first
   * call empties it of what an earlier run left.
   */
  folder(): Promise<string>;
  /** Writes `profile` to a new file only the owner can read and answers its path. */
  write(profile: NonoProfile): Promise<string>;
  /** Removes a written file; never rejects, and logs a failure. */
  remove(file: string): Promise<void>;
};

const OWNER_FOLDER = 0o700;
const OWNER_FILE = 0o600;

/** The profile files below `<dataDir>/sandbox`, which no confined process may write. */
export function profileFiles(dataDir: string, logger: Logger): ProfileFiles {
  let cleared: Promise<void> | undefined;

  const removeIfPossible = (path: string) =>
    rm(path, { recursive: true, force: true }).catch((error: unknown) => {
      logger.warn("sandbox profile not removed", { code: errorCode(error) });
    });

  async function make(): Promise<string> {
    const path = join(dataDir, "sandbox");
    await mkdir(path, { recursive: true, mode: OWNER_FOLDER });
    await chmod(path, OWNER_FOLDER);
    return realpath(path);
  }

  async function clear(folder: string): Promise<void> {
    const entries = await readdir(folder);
    await Promise.all(entries.map((entry) => removeIfPossible(join(folder, entry))));
  }

  async function clearedFolder(): Promise<string> {
    const made = await make();
    cleared ??= clear(made).catch((error: unknown) => {
      cleared = undefined;
      throw error;
    });
    await cleared;
    return made;
  }

  return {
    folder: clearedFolder,
    async write(profile) {
      const file = join(await clearedFolder(), `${crypto.randomUUID()}.json`);
      await writeFile(file, JSON.stringify(profile), { mode: OWNER_FILE, flag: "wx" });
      return file;
    },
    async remove(file) {
      await removeIfPossible(file);
    },
  };
}
