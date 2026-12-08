import { domainError, err, ok } from "@livespec/contracts";
import type { GitResult } from "./exec.ts";

/** Refuse caller values that git would parse as options. */
export function plainArgs(...values: readonly string[]): GitResult<void> {
  const bad = values.find((value) => value.startsWith("-"));
  return bad === undefined ? ok(undefined) : err(domainError("failed", `invalid argument: ${bad}`));
}
