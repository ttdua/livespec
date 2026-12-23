import { inheritedEnv, runProcess } from "../git-cli/runner.ts";

/** Copies the named top-level entries of `from` into the existing folder `to`. */
export type CopyFiles = (
  from: string,
  to: string,
  names: readonly string[],
) => Promise<{ readonly ok: boolean }>;

const COPY_TIMEOUT_MS = 600_000;
/** Links stay links, and file systems that can share blocks do. */
const COPY_COMMAND =
  process.platform === "darwin" ? ["/bin/cp", "-cRp"] : ["/bin/cp", "-a", "--reflink=auto"];

/** Copies with the system `cp`, which is much faster than Bun's `fs.cp` and uses less memory. */
export const systemCopyFiles: CopyFiles = async (from, to, names) => {
  // `cp` without a source is a usage error.
  if (names.length === 0) return { ok: true };
  // The `./` keeps a name that starts with `-` from being read as an option.
  const sources = names.map((name) => `./${name}`);
  const result = await runProcess([...COPY_COMMAND, ...sources, `${to}/`], {
    cwd: from,
    env: inheritedEnv(),
    timeoutMs: COPY_TIMEOUT_MS,
  });
  return { ok: result.code === 0 };
};
