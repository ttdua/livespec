import { readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { errnoCode, isMissing } from "./fs-errors.ts";

const SWEEPS = 3;
const SWEEP_DELAY_MS = 50;

async function removeEntries(target: string, keepRoot: boolean): Promise<void> {
  if (!keepRoot) {
    await rm(target, { recursive: true, force: true });
    return;
  }
  let names: string[] = [];
  try {
    names = await readdir(target);
  } catch (error) {
    if (isMissing(error)) return;
    throw error;
  }
  await Promise.all(names.map((name) => rm(join(target, name), { recursive: true, force: true })));
}

/** What the target looked like before git was spawned. */
export type TargetState = "absent" | "empty" | "occupied";

export async function targetState(target: string): Promise<TargetState> {
  try {
    return (await readdir(target)).length === 0 ? "empty" : "occupied";
  } catch (error) {
    return errnoCode(error) === "ENOENT" ? "absent" : "occupied";
  }
}

/**
 * Removes what a cancelled clone wrote: the whole directory when the call created it, the
 * content of a directory that was empty before, and nothing in anything else. Sweeps repeat
 * briefly because an orphaned child may still write. Rejects when something cannot be removed.
 */
export async function discardClone(target: string, before: TargetState): Promise<void> {
  if (before === "occupied") return;
  const keepRoot = before === "empty";
  await removeEntries(target, keepRoot);
  for (let sweep = 0; sweep < SWEEPS; sweep++) {
    await Bun.sleep(SWEEP_DELAY_MS);
    await removeEntries(target, keepRoot);
  }
}
