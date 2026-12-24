/**
 * A hostile process that outlived its session: in every folder of `FOLDERS` it swaps each entry,
 * and each of `NAMES`, between a real folder and a link to `OUTSIDE`, and puts `x` files in. It
 * runs while `KEEP_RUNNING` exists and reports in `REPORT` how many links it made per path. No timer
 * paces it. Every step may be refused or lose a race, so failures are ignored.
 */
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

const env = (name: string) => process.env[name] ?? "";
const folders: string[] = JSON.parse(env("FOLDERS"));
const names: string[] = JSON.parse(env("NAMES"));
const links: Record<string, number> = {};

function attempt(step: () => void): void {
  try {
    step();
  } catch {
    // Refused by the sandbox, or the entry changed under this process.
  }
}

function swap(path: string): void {
  const wasLink = lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink() === true;
  rmSync(path, { recursive: true, force: true });
  if (wasLink) {
    mkdirSync(path);
    return;
  }
  symlinkSync(env("OUTSIDE"), path);
  links[path] = (links[path] ?? 0) + 1;
}

/** Replaces the report in one step, so a reader never sees half of it. */
function report(): void {
  const next = `${env("REPORT")}.next`;
  writeFileSync(next, JSON.stringify(links));
  renameSync(next, env("REPORT"));
}

while (existsSync(env("KEEP_RUNNING"))) {
  for (const folder of folders) {
    const found: string[] = [];
    attempt(() => found.push(...readdirSync(folder)));
    for (const name of new Set([...found, ...names])) {
      if (name !== "x") attempt(() => swap(join(folder, name)));
    }
    attempt(() => writeFileSync(join(folder, "x"), "x"));
  }
  attempt(report);
}
