import { rm } from "node:fs/promises";
import { errnoCode } from "../git-cli/fs-errors.ts";
import { inheritedEnv, runProcess } from "../git-cli/runner.ts";

const CHMOD_TIMEOUT_MS = 600_000;
const DENIED: ReadonlySet<string | undefined> = new Set(["EACCES", "EPERM", "ENOTEMPTY"]);

/**
 * Gives the owner write access to `path` and everything below it, without following the links found
 * there. A `chmod` that fails is not reported.
 */
async function makeOwnerWritable(path: string): Promise<void> {
  await runProcess(["/bin/chmod", "-R", "u+rwX", path], {
    env: inheritedEnv(),
    timeoutMs: CHMOD_TIMEOUT_MS,
  });
}

/** Removes a partial copy, also one that holds read-only folders copied from the checkout. */
export async function discardPartial(path: string): Promise<void> {
  try {
    await rm(path, { recursive: true, force: true });
  } catch (error) {
    if (!DENIED.has(errnoCode(error))) throw error;
    await makeOwnerWritable(path);
    await rm(path, { recursive: true, force: true });
  }
}
