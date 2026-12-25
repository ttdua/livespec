import { domainError, err, ok } from "@livespec/contracts";
import { asFailed, type GitExec, type GitResult } from "./exec.ts";

/** A line by which git reports a failure; a warning is none. */
const REPORTED_FAILURE = /^(?:error|fatal): /m;

/**
 * The sha of the commit `ref` names in the top level `cwd`. `not-found` only when git answers that it
 * knows no such commit; a git that is stopped or reports a damaged repository is `failed`.
 */
export async function resolveCommit(
  exec: GitExec,
  cwd: string,
  ref: string,
): Promise<GitResult<string>> {
  const args = ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`];
  const result = await exec.raw(args, { cwd });
  if (!result.ok) return result;
  const { code, stdout, stderr } = result.value;
  if (code === 0) return ok(stdout.trim());
  return code === 1 && !REPORTED_FAILURE.test(stderr)
    ? err(domainError("not-found", `unknown ref: ${ref}`))
    : asFailed(exec.failure(args, result.value));
}

/** Whether `ancestor` is an ancestor of `descendant`, two known commits; every failure is `failed`. */
export async function isKnownAncestor(
  exec: GitExec,
  cwd: string,
  ancestor: string,
  descendant: string,
): Promise<GitResult<boolean>> {
  const args = ["merge-base", "--is-ancestor", ancestor, descendant];
  const result = await exec.raw(args, { cwd });
  if (!result.ok) return result;
  const { code } = result.value;
  return code === 0 || code === 1 ? ok(code === 0) : asFailed(exec.failure(args, result.value));
}
