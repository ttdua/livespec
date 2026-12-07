import { renameSync, rmSync } from "node:fs";
import { join } from "node:path";

/** Name of the active log file, or of rotated file `n` (`livespec.<n>.log`). */
export function logFileName(n?: number): string {
  return n === undefined ? "livespec.log" : `livespec.${n}.log`;
}

function renameIfPresent(from: string, to: string): void {
  try {
    renameSync(from, to);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}

/** Shifts `livespec.<n>.log` up by one, drops files beyond `maxFiles`, and moves the active file to `.1`. */
export function rotateLogFiles(dir: string, maxFiles: number): void {
  if (maxFiles < 1) {
    rmSync(join(dir, logFileName()), { force: true });
    return;
  }
  rmSync(join(dir, logFileName(maxFiles)), { force: true });
  for (let n = maxFiles - 1; n >= 1; n--) {
    renameIfPresent(join(dir, logFileName(n)), join(dir, logFileName(n + 1)));
  }
  renameIfPresent(join(dir, logFileName()), join(dir, logFileName(1)));
}
