import { rm } from "node:fs/promises";
import { errnoCode } from "../git-cli/fs-errors.ts";
import { inheritedEnv, runProcess } from "../git-cli/runner.ts";

const CHMOD_TIMEOUT_MS = 600_000;
const DENIED: ReadonlySet<string | undefined> = new Set(["EACCES", "EPERM", "ENOTEMPTY"]);

/** Removes a partial copy, also one that holds read-only folders copied from the checkout. */
export async function discardPartial(path: string): Promise<void> {
  try {
    await rm(path, { recursive: true, force: true });
  } catch (error) {
    if (!DENIED.has(errnoCode(error))) throw error;
    // `chmod -R` does not follow the links it finds. Its exit code adds nothing: `rm` decides.
    await runProcess(["/bin/chmod", "-R", "u+rwX", path], {
      env: inheritedEnv(),
      timeoutMs: CHMOD_TIMEOUT_MS,
    });
    await rm(path, { recursive: true, force: true });
  }
}
