import { readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import type { CloneProgress } from "@livespec/contracts";
import { createProgressParser } from "./clone-progress.ts";

const SWEEPS = 3;
const SWEEP_DELAY_MS = 50;

/** Parses git stderr into progress reports and guarantees a final `resolving` 100 on success. */
export class CloneReporter {
  #last: CloneProgress | undefined;
  readonly #parser: { push(chunk: string): void };
  readonly #onProgress: (p: CloneProgress) => void;

  constructor(onProgress: (p: CloneProgress) => void) {
    this.#onProgress = onProgress;
    this.#parser = createProgressParser((p) => {
      this.#last = p;
      onProgress(p);
    });
  }

  /** Bound so it can be handed to the runner directly. */
  readonly pushStderr = (chunk: string): void => this.#parser.push(chunk);

  finish(): void {
    if (this.#last?.phase === "resolving" && this.#last.percent === 100) return;
    this.#last = { phase: "resolving", percent: 100 };
    this.#onProgress(this.#last);
  }
}

async function removeEntries(target: string, keepRoot: boolean): Promise<void> {
  if (!keepRoot) {
    await rm(target, { recursive: true, force: true });
    return;
  }
  let names: string[] = [];
  try {
    names = await readdir(target);
  } catch {
    return;
  }
  await Promise.all(names.map((name) => rm(join(target, name), { recursive: true, force: true })));
}

/**
 * Removes what a cancelled clone wrote: the whole directory when the call created it, else
 * everything inside it. Sweeps repeat briefly because an orphaned child may still write.
 */
export async function discardClone(target: string, existed: boolean): Promise<void> {
  await removeEntries(target, existed);
  for (let sweep = 0; sweep < SWEEPS; sweep++) {
    await Bun.sleep(SWEEP_DELAY_MS);
    await removeEntries(target, existed);
  }
}
