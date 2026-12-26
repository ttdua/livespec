import { randomUUID } from "node:crypto";
import { chmod, lstat, mkdir, readdir, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { errnoCode, makeWritable, whenMissing } from "./fs-util.ts";
import type { SnapshotFile } from "../domain/values.ts";
import type { Materialiser } from "../ports.ts";

const exists = (path: string) => lstat(path).then(() => true, whenMissing(false));

async function writeFiles(dir: string, files: readonly SnapshotFile[]): Promise<void> {
  for (const f of files) {
    const target = join(dir, f.path);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, f.bytes);
  }
}

/** Deepest first, so a folder is locked only after its contents. */
async function lockTree(dir: string): Promise<void> {
  const info = await lstat(dir);
  if (info.isDirectory()) {
    for (const entry of await readdir(dir)) await lockTree(join(dir, entry));
    await chmod(dir, 0o555);
  } else {
    await chmod(dir, 0o444);
  }
}

export function createMaterialiser(root: string): Materialiser {
  const versions = join(root, "v");
  return {
    async ensure({ name, contentHash, files }) {
      const folder = join(versions, contentHash, name);
      // Re-locking is idempotent and covers a crash between rename and lock.
      if (await exists(folder)) {
        await lockTree(join(versions, contentHash));
        return folder;
      }
      const temp = join(versions, `.tmp-${contentHash}-${randomUUID()}`);
      let renamed = false;
      try {
        await writeFiles(join(temp, name), files);
        try {
          await rename(temp, join(versions, contentHash));
          renamed = true;
        } catch (error) {
          const code = errnoCode(error);
          // A locked winner folder can make the rename fail with EACCES instead.
          const lostRace = code === "EEXIST" || code === "ENOTEMPTY";
          const lockedWinner = code === "EACCES" && (await exists(join(versions, contentHash)));
          if (!lostRace && !lockedWinner) throw error;
          // Another ensure won the race; its folder is the one to use.
          await lockTree(join(versions, contentHash));
          return folder;
        }
        await lockTree(join(versions, contentHash));
        return folder;
      } finally {
        if (!renamed) {
          await makeWritable(temp);
          await rm(temp, { recursive: true, force: true });
        }
      }
    },
  };
}
