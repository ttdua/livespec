import { inheritedEnv, runProcess } from "../git-cli/runner.ts";

/** Copies the named top-level entries of `from` into the existing folder `to`. */
export type CopyFiles = (
  from: string,
  to: string,
  names: readonly string[],
) => Promise<CopyOutcome>;

export type CopyOutcome = {
  readonly ok: boolean;
  /** Exit status of a failed copy command; null or absent when it has none. */
  readonly exitCode?: number | null;
  readonly timedOut?: boolean;
};

const COPY_TIMEOUT_MS = 600_000;
/** Links stay links, and file systems that can share blocks do. */
const COPY_COMMAND =
  process.platform === "darwin" ? ["/bin/cp", "-cRp"] : ["/bin/cp", "-a", "--reflink=auto"];

/** `name` in the current folder, as an operand that is never read as an option. */
const asPathOperand = (name: string) => `./${name}`;

/** Copies with the system `cp`. */
export const systemCopyFiles: CopyFiles = async (from, to, names) => {
  const nothingToCopy = names.length === 0;
  if (nothingToCopy) return { ok: true };
  const result = await runProcess([...COPY_COMMAND, ...names.map(asPathOperand), `${to}/`], {
    cwd: from,
    env: inheritedEnv(),
    timeoutMs: COPY_TIMEOUT_MS,
  });
  return { ok: result.code === 0, exitCode: result.code, timedOut: result.timedOut };
};
