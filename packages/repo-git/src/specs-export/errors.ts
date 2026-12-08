import { domainError, type DomainError } from "@livespec/contracts";
import type { RepoWorkspaceErrorCode } from "../workspace/errors.ts";

export type SpecsExportErrorCode = RepoWorkspaceErrorCode | "aborted";

/** The export stopped at a signal check; `exported` is the commit already made, if any. */
export function aborted(exported?: string): DomainError<"aborted"> {
  return exported === undefined
    ? domainError("aborted", "export aborted")
    : domainError("aborted", "export aborted", { exported });
}
