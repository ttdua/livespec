import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { SandboxRunner } from "../../src/sandbox/sandbox.ts";

/** Outside the temporary folders, because a data directory in one fails the check. */
const BASE = join(import.meta.dir, "../../../../.task/sandbox-check");

const made: string[] = [];

export function freshDataDir(): string {
  mkdirSync(BASE, { recursive: true });
  const dir = realpathSync(mkdtempSync(join(BASE, "d-")));
  made.push(dir);
  return dir;
}

export function removeDataDirs(): void {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
}

export const FOUND = () => "/opt/bin/nono";

/** A `nono` of `version` that lets the probe write the folders named in `writes`. */
export function prober(
  writes: () => readonly ("locked" | "scratch")[],
  o: { stderr?: string; version?: string } = {},
) {
  const runs: { command: string; args: readonly string[] }[] = [];
  const probed: string[] = [];
  const run: SandboxRunner = async ({ command, args }) => {
    runs.push({ command, args });
    if (args[0] === "--version") {
      return { code: 0, stdout: o.version ?? "nono 0.84.0\n", stderr: "" };
    }
    const [locked = "", scratch = ""] = args.slice(-2);
    const folders = { locked, scratch };
    probed.push(dirname(locked));
    for (const name of writes()) writeFileSync(join(folders[name], "probe"), "x\n");
    return { code: 0, stdout: "", stderr: o.stderr ?? "" };
  };
  return { runs, probed, run };
}
