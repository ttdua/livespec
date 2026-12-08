import { domainError, type DomainError, type GitErrorCode } from "@livespec/contracts";

export type RepoWorkspaceErrorCode =
  | GitErrorCode
  | "invalid-name"
  | "origin-mismatch"
  | "push-refused";

export function invalidName(message: string): DomainError<"invalid-name"> {
  return domainError("invalid-name", message);
}
