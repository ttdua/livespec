/**
 * A hostile process that outlived its session: in every folder of `FOLDERS` it swaps each entry,
 * and each of `NAMES`, between a real folder and a link to `OUTSIDE`, and puts `x` files in. It
 * runs while `KEEP_RUNNING` exists. No timer paces it. Every step may be refused or lose a race, so
 * failures are ignored.
 *
 * One of its rounds is shorter than the start of a single `mkdir`, so nobody else could ever make a
 * folder inside a swapped one. After each burst it therefore removes `SPARED` and leaves that path
 * alone until somebody has made `AWAITED` in it, then swaps on at once. `REPORT` holds the number
 * of rounds, of links made per path and of times `AWAITED` was made by somebody else.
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
import { join, sep } from "node:path";

const env = (name: string) => process.env[name] ?? "";
const folders: string[] = JSON.parse(env("FOLDERS"));
const names: string[] = JSON.parse(env("NAMES"));
const spared = env("SPARED");
const links: Record<string, number> = {};
const BURST_ROUNDS = 100;
/** Ends a quiet spell in which nobody makes `AWAITED`. */
const QUIET_ROUNDS = 2000;
let rounds = 0;
let awaitedMade = 0;
/** Rounds left of the burst, or of the quiet spell when `isQuiet`. */
let left = BURST_ROUNDS;
let isQuiet = false;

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
  writeFileSync(next, JSON.stringify({ rounds, links, awaitedMade }));
  renameSync(next, env("REPORT"));
}

const isSpared = (path: string) => isQuiet && `${path}${sep}`.startsWith(`${spared}${sep}`);

/** Starts a quiet spell only when nothing of its own is left there. */
function startQuiet(): void {
  rmSync(spared, { recursive: true, force: true });
  if (lstatSync(spared, { throwIfNoEntry: false }) !== undefined) return;
  isQuiet = true;
  left = QUIET_ROUNDS;
}

function endQuiet(): void {
  isQuiet = false;
  left = BURST_ROUNDS;
}

function changePace(): void {
  left -= 1;
  if (!isQuiet) {
    if (left <= 0) startQuiet();
    return;
  }
  if (lstatSync(env("AWAITED"), { throwIfNoEntry: false })?.isDirectory() === true) {
    awaitedMade += 1;
    endQuiet();
  } else if (left <= 0) endQuiet();
}

while (existsSync(env("KEEP_RUNNING"))) {
  attempt(changePace);
  for (const folder of folders) {
    if (isSpared(folder)) continue;
    const found: string[] = [];
    attempt(() => found.push(...readdirSync(folder)));
    for (const name of new Set([...found, ...names])) {
      const path = join(folder, name);
      if (name !== "x" && !isSpared(path)) attempt(() => swap(path));
    }
    attempt(() => writeFileSync(join(folder, "x"), "x"));
  }
  rounds += 1;
  attempt(report);
}
