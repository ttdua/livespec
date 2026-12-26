import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const FIXTURES = join(import.meta.dir, "../fixtures/hooks");

/** Points the marking hooks of `folder` at `mark`, the file their next run appends its name to. */
export function redirectMarkingHooks(folder: string, mark: string): void {
  writeFileSync(join(folder, ".mark"), `${mark}\n`);
}

/** Hooks in `folder` that append their own name to `mark`. */
export function installMarkingHooks(folder: string, mark: string, names: readonly string[]): void {
  mkdirSync(folder, { recursive: true });
  redirectMarkingHooks(folder, mark);
  for (const name of names) symlinkSync(join(FIXTURES, "mark.sh"), join(folder, name));
}

/** A hook in `folder` that exits 1. */
export function installFailingHook(folder: string, name: string): void {
  mkdirSync(folder, { recursive: true });
  symlinkSync(join(FIXTURES, "fail.sh"), join(folder, name));
}
