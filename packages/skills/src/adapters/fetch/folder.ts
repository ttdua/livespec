import { lstat, readFile, readdir, stat } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { domainError, err, ok, type Async } from "@livespec/contracts";
import { errnoCode } from "../fs-util.ts";
import { isInsideRoots } from "./folder-roots.ts";
import type { SourceFetcher } from "../../ports.ts";
import {
  MAX_SOURCE_BYTES,
  MAX_SOURCE_FILES,
  type FetchErrorCode,
  type Snapshot,
  type SnapshotFile,
} from "../../domain/values.ts";

const unreadable = (path: string) => err(domainError("unreachable", `cannot read ${path}`));

/** Reads regular files under `root` (a root symlink is followed once; nested links are skipped). */
export async function readFolderFiles(
  root: string,
): Async<readonly SnapshotFile[], FetchErrorCode> {
  let rootStat;
  try {
    rootStat = await stat(root);
  } catch (e) {
    const code = errnoCode(e);
    return code === "ENOENT" || code === "ENOTDIR"
      ? err(domainError("not-found", `folder not found: ${root}`))
      : unreadable(root);
  }
  if (!rootStat.isDirectory()) return err(domainError("invalid-source", `not a folder: ${root}`));

  const files: SnapshotFile[] = [];
  let bytes = 0;
  const tooLarge = () => err(domainError("too-large", "source exceeds the size or file limit"));
  const pending: string[] = [""];
  for (let rel = pending.pop(); rel !== undefined; rel = pending.pop()) {
    let entries;
    try {
      entries = await readdir(join(root, rel), { withFileTypes: true });
    } catch {
      return unreadable(rel === "" ? root : rel);
    }
    for (const entry of entries) {
      const path = rel === "" ? entry.name : `${rel}/${entry.name}`;
      if (entry.isDirectory()) {
        if (entry.name !== ".git") pending.push(path);
        continue;
      }
      if (!entry.isFile()) continue;
      try {
        const info = await lstat(join(root, path));
        if (!info.isFile()) continue;
        bytes += info.size;
        if (files.length + 1 > MAX_SOURCE_FILES || bytes > MAX_SOURCE_BYTES) return tooLarge();
        files.push({ path, bytes: new Uint8Array(await readFile(join(root, path))) });
      } catch {
        return unreadable(path);
      }
    }
  }
  return ok(files);
}

/** Without `roots` any absolute folder is read; with them, only folders inside one of them. */
export function createFolderFetcher(roots?: readonly string[]): SourceFetcher {
  return {
    async fetch(spec): Async<Snapshot, FetchErrorCode> {
      if (spec.kind !== "folder" || !isAbsolute(spec.path)) {
        return err(domainError("invalid-source", "a folder source needs an absolute path"));
      }
      if (roots !== undefined && !(await isInsideRoots(spec.path, roots))) {
        return err(
          domainError("invalid-source", "folder must be inside an allowed folder", {
            reason: "outside-roots",
          }),
        );
      }
      const files = await readFolderFiles(spec.path);
      return files.ok ? ok({ revision: null, files: files.value }) : files;
    },
  };
}

export const folderFetcher: SourceFetcher = createFolderFetcher();
